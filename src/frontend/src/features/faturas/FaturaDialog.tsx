import { useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react'
import { AnimatePresence, motion, useReducedMotion } from 'framer-motion'
import { toast } from 'sonner'
import { Barcode, CreditCard, ExternalLink, Loader2, QrCode, RefreshCw, ShieldAlert } from 'lucide-react'
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Button } from '@/components/ui/button'
import { QueryError } from '@/components/shared/QueryError'
import { ApiError, mensagemErro } from '@/lib/http'
import { cn } from '@/lib/utils'
import { useInvoice, usePayInvoice, type AvailableMethod, type BillingType, type CardInput, type PaymentMethod } from './api'
import { CamposCartao } from './CamposCartao'
import { CARTAO_VAZIO, errosDoCartao } from './cartao'
import { HistoricoFatura } from './HistoricoFatura'
import { PainelBoleto, PainelPix } from './InstrucoesPagamento'
import { aberta, formatarData, formatarValor, rotuloCartao, rotuloForma, statusExibido } from './rotulos'

/** Acompanhamento automático limitado: depois disso, só pelo botão "Atualizar". */
const ACOMPANHAR_POR_MS = 5 * 60_000

const MEIOS: { valor: BillingType; titulo: string; icone: typeof QrCode }[] = [
  { valor: 'PIX', titulo: 'PIX', icone: QrCode },
  { valor: 'BOLETO', titulo: 'Boleto', icone: Barcode },
  { valor: 'CREDIT_CARD', titulo: 'Cartão', icone: CreditCard },
]

/** A cobrança, com esta forma disponível, já aceita o meio sem trocar? (espelha o backend) */
function aceita(disponivel: AvailableMethod | null, meio: BillingType): boolean {
  if (meio === 'PIX') return disponivel === null || ['PIX', 'BOLETO', 'UNDEFINED'].includes(disponivel)
  if (meio === 'BOLETO') return disponivel === null || ['BOLETO', 'UNDEFINED'].includes(disponivel)
  return disponivel === 'CREDIT_CARD'
}

function Linha({ rotulo, children }: { rotulo: string; children: ReactNode }) {
  return (
    <div className="flex items-baseline justify-between gap-3 border-b border-border/60 py-2 text-[13px] last:border-none">
      <dt className="text-muted-foreground">{rotulo}</dt>
      <dd className="text-right text-ink">{children}</dd>
    </div>
  )
}

/**
 * Detalhe da fatura da mensalidade e "Escolher como pagar" (PIX, boleto ou
 * cartão) — vale só para ESTA fatura, na mesma cobrança; a preferência das
 * próximas mensalidades não muda. "Paga" só aparece depois que o provedor
 * confirma (webhook/consulta); a tela acompanha por alguns minutos.
 */
export function FaturaDialog({
  faturaId,
  onOpenChange,
  formaPagamento,
}: {
  faturaId: string | null
  onOpenChange: (v: boolean) => void
  formaPagamento: PaymentMethod | undefined
}) {
  const reduzir = useReducedMotion()
  const [acompanhando, setAcompanhando] = useState(true)
  const [meio, setMeio] = useState<BillingType | null>(null)
  const [usarSalvo, setUsarSalvo] = useState(true)
  const [cartao, setCartao] = useState<CardInput>(CARTAO_VAZIO)
  const [consentimento, setConsentimento] = useState(false)
  const [tentou, setTentou] = useState(false)
  const [erro, setErro] = useState<string | null>(null)
  const pagar = usePayInvoice(faturaId)
  const enviando = useRef(false)
  const { data: fatura, isLoading, error, refetch, isFetching } = useInvoice(faturaId, acompanhando)
  const extra = fatura?.purpose === 'extra'

  useEffect(() => {
    if (!faturaId) {
      setCartao(CARTAO_VAZIO) // dados do cartão não sobrevivem ao fechar
      return
    }
    setAcompanhando(true)
    setMeio(null)
    setUsarSalvo(true)
    setConsentimento(false)
    setTentou(false)
    setErro(null)
    const id = window.setTimeout(() => setAcompanhando(false), ACOMPANHAR_POR_MS)
    return () => window.clearTimeout(id)
  }, [faturaId])

  const status = fatura ? statusExibido(fatura) : null
  const emAberto = !!fatura && aberta(fatura)
  const verificando = fatura?.cardCharge === 'verifying' || fatura?.cardCharge === 'processing'
  const pendente = pagar.isPending
  const salvo = formaPagamento?.card
  // Meio sugerido: o que a cobrança já aceita (PIX > boleto > cartão).
  const meioAtivo: BillingType = meio ?? (fatura ? (MEIOS.find((m) => aceita(fatura.availableMethod, m.valor))?.valor ?? 'PIX') : 'PIX')
  const cartaoNovo = meioAtivo === 'CREDIT_CARD' && (!salvo || !usarSalvo)
  const errosCartao = cartaoNovo ? errosDoCartao(cartao) : {}
  const pix = fatura?.instructions.pix
  const boleto = fatura?.instructions.boleto

  function enviar(e?: FormEvent) {
    e?.preventDefault()
    if (!fatura || enviando.current || pendente || verificando) return
    setTentou(true)
    setErro(null)
    if (meioAtivo === 'CREDIT_CARD' && (!consentimento || Object.keys(errosCartao).length)) return

    enviando.current = true
    pagar.mutate(
      {
        method: meioAtivo,
        consent: meioAtivo === 'CREDIT_CARD' ? consentimento : undefined,
        card: cartaoNovo ? { ...cartao, number: cartao.number.replace(/\D/g, '') } : undefined,
      },
      {
        onSuccess: (r) => {
          if (r.state === 'paid') toast.success(r.message)
          else if (r.state === 'failed') setErro(r.message)
          else toast.info(r.message)
          setCartao((c) => ({ ...c, ccv: '' }))
          void refetch()
        },
        onError: (err) => {
          setCartao((c) => ({ ...c, ccv: '' })) // CVV sempre redigitado
          setErro(err instanceof ApiError && (err.status === 409 || err.status === 422 || err.status === 503) ? err.message : mensagemErro(err))
        },
        onSettled: () => {
          enviando.current = false
        },
      },
    )
  }

  return (
    <Dialog open={!!faturaId} onOpenChange={(v) => !pendente && onOpenChange(v)}>
      <DialogContent className="max-h-[92vh] overflow-y-auto sm:max-w-[560px]">
        <DialogHeader>
          <DialogTitle className="font-display text-lg">{extra ? 'Cobrança avulsa' : 'Fatura da mensalidade'}</DialogTitle>
          <DialogDescription>
            {extra ? 'Cobrança extra da AW Code' : 'Cobrança da assinatura da plataforma'} — não é nota fiscal.
          </DialogDescription>
        </DialogHeader>

        {isLoading && (
          <div className="flex items-center justify-center gap-2 py-10 text-sm text-muted-foreground" role="status">
            <Loader2 className="size-4 animate-spin" /> Carregando fatura…
          </div>
        )}
        {error && !fatura && <QueryError error={error} onRetry={() => void refetch()} />}

        {fatura && status && (
          <div className="flex flex-col gap-4">
            <div className="flex items-center justify-between gap-3">
              <div>
                <div className="font-display text-2xl text-ink">{formatarValor(fatura.amount)}</div>
                <div className="text-[12.5px] text-muted-foreground">
                  {extra ? (fatura.description ?? 'Cobrança extra') : (fatura.planName ?? 'Plano')}
                  {!extra && fatura.currentContract === false && ' · contrato anterior'}
                </div>
              </div>
              <AnimatePresence mode="wait" initial={false}>
                <motion.span
                  key={status.label}
                  initial={reduzir ? false : { scale: 0.85, opacity: 0 }}
                  animate={{ scale: 1, opacity: 1 }}
                  className={cn('rounded-full px-2.5 py-1 text-[11.5px] font-semibold', status.classe)}
                  aria-live="polite"
                >
                  {status.label}
                </motion.span>
              </AnimatePresence>
            </div>

            <dl>
              <Linha rotulo="Vencimento">{formatarData(fatura.dueAt)}</Linha>
              {fatura.periodStart && <Linha rotulo="Período">{formatarData(fatura.periodStart)} a {formatarData(fatura.periodEnd)}</Linha>}
              <Linha rotulo="Emitida via">{rotuloForma(fatura.issuedMethod)}</Linha>
              {emAberto && <Linha rotulo="Disponível agora">{rotuloForma(fatura.availableMethod)}</Linha>}
              {fatura.status === 'paid' && (
                <>
                  <Linha rotulo="Pago em">{formatarData(fatura.paidAt)}</Linha>
                  <Linha rotulo="Pago via">
                    {rotuloForma(fatura.paidMethod)}
                    {rotuloCartao(fatura.paidCard) && <span className="ml-1 text-muted-foreground">({rotuloCartao(fatura.paidCard)})</span>}
                  </Linha>
                </>
              )}
              {fatura.status === 'refunded' && <Linha rotulo="Estornada em">{formatarData(fatura.refundedAt)}</Linha>}
              {fatura.status === 'cancelled' && <Linha rotulo="Cancelada em">{formatarData(fatura.cancelledAt)}</Linha>}
            </dl>

            {verificando && (
              <p role="status" className="rounded-lg border border-sky-500/30 bg-sky-500/5 px-3 py-2 text-[13px] text-sky-200">
                Pagamento no cartão em verificação. Assim que o provedor confirmar, a fatura é atualizada — não pague de novo.
              </p>
            )}

            {emAberto && !verificando && (
              <form noValidate onSubmit={enviar} aria-busy={pendente || undefined} className="flex flex-col gap-3">
                <div>
                  <h3 className="mb-0.5 text-[13.5px] font-semibold text-ink">Escolher como pagar</h3>
                  <p className="text-[12px] text-muted-foreground">Vale só para esta fatura. As próximas mensalidades seguem a forma de pagamento da assinatura.</p>
                </div>

                <div role="radiogroup" aria-label="Meio de pagamento desta fatura" className="grid grid-cols-3 gap-2">
                  {MEIOS.map((m) => {
                    const Icone = m.icone
                    const ativo = meioAtivo === m.valor
                    return (
                      <button
                        key={m.valor}
                        type="button"
                        role="radio"
                        aria-checked={ativo}
                        disabled={pendente}
                        onClick={() => {
                          setMeio(m.valor)
                          setErro(null)
                          setTentou(false)
                        }}
                        className={cn(
                          'flex flex-col items-center gap-1 rounded-xl border px-2 py-2.5 text-[12.5px] font-semibold transition-colors focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none',
                          ativo ? 'border-gold bg-gold/5 text-ink' : 'border-border text-muted-foreground hover:border-foreground/30',
                        )}
                      >
                        <Icone className={cn('size-4', ativo ? 'text-gold' : 'text-muted-2')} />
                        {m.titulo}
                      </button>
                    )
                  })}
                </div>

                <AnimatePresence mode="wait" initial={false}>
                  <motion.div
                    key={meioAtivo}
                    initial={reduzir ? false : { opacity: 0, y: 6 }}
                    animate={{ opacity: 1, y: 0 }}
                    exit={reduzir ? { opacity: 0 } : { opacity: 0, y: -6 }}
                    transition={{ duration: 0.18 }}
                    className="flex flex-col gap-3"
                  >
                    {meioAtivo === 'PIX' && (pix ? <PainelPix pix={pix} /> : (
                      <Button type="submit" disabled={pendente} aria-busy={pendente || undefined} className="bg-gold text-primary-foreground hover:bg-gold-hover">
                        {pendente ? <Loader2 className="size-4 animate-spin" /> : <QrCode className="size-4" />}
                        {pendente ? 'Gerando PIX…' : 'Gerar PIX para esta fatura'}
                      </Button>
                    ))}

                    {meioAtivo === 'BOLETO' && (boleto ? <PainelBoleto boleto={boleto} /> : (
                      <Button type="submit" disabled={pendente} aria-busy={pendente || undefined} className="bg-gold text-primary-foreground hover:bg-gold-hover">
                        {pendente ? <Loader2 className="size-4 animate-spin" /> : <Barcode className="size-4" />}
                        {pendente ? 'Gerando boleto…' : 'Gerar boleto para esta fatura'}
                      </Button>
                    ))}

                    {meioAtivo === 'CREDIT_CARD' && (
                      <>
                        {salvo && (
                          <div role="radiogroup" aria-label="Qual cartão usar" className="flex flex-wrap gap-2">
                            {[
                              { v: true, t: `Usar ${rotuloCartao(salvo as { brand: string | null; last4: string })}` },
                              { v: false, t: 'Usar outro cartão' },
                            ].map((op) => (
                              <button
                                key={String(op.v)}
                                type="button"
                                role="radio"
                                aria-checked={usarSalvo === op.v}
                                disabled={pendente}
                                onClick={() => setUsarSalvo(op.v)}
                                className={cn(
                                  'rounded-full border px-3 py-1.5 text-[12.5px] transition-colors',
                                  usarSalvo === op.v ? 'border-gold bg-gold/10 text-ink' : 'border-border text-muted-foreground hover:text-foreground',
                                )}
                              >
                                {op.t}
                              </button>
                            ))}
                          </div>
                        )}
                        {cartaoNovo && (
                          <>
                            <CamposCartao prefixo="fat" valor={cartao} onChange={setCartao} erros={errosCartao} mostrarErros={tentou} desabilitado={pendente} />
                            <p className="text-[11.5px] text-muted-foreground">Este cartão é usado só nesta fatura e não é salvo.</p>
                          </>
                        )}
                        <label className={cn('flex items-start gap-2.5 rounded-xl border p-3 text-[12.5px]', tentou && !consentimento ? 'border-red/50' : 'border-border')}>
                          <input
                            type="checkbox"
                            className="mt-0.5 size-4 accent-[var(--gold)]"
                            checked={consentimento}
                            disabled={pendente}
                            onChange={(e) => setConsentimento(e.target.checked)}
                            aria-describedby={tentou && !consentimento ? 'fat-consent-erro' : undefined}
                          />
                          <span>
                            Autorizo cobrar {formatarValor(fatura.amount)} desta fatura neste cartão agora.
                            {tentou && !consentimento && <span id="fat-consent-erro" className="mt-1 block text-red-soft">Marque a autorização para pagar.</span>}
                          </span>
                        </label>
                        <Button type="submit" disabled={pendente} aria-busy={pendente || undefined} className="bg-gold text-primary-foreground hover:bg-gold-hover">
                          {pendente ? <Loader2 className="size-4 animate-spin" /> : <CreditCard className="size-4" />}
                          {pendente ? 'Processando pagamento…' : `Pagar ${formatarValor(fatura.amount)}`}
                        </Button>
                      </>
                    )}

                    {!aceita(fatura.availableMethod, meioAtivo) && meioAtivo !== 'CREDIT_CARD' && (
                      <p className="text-[11.5px] text-muted-2">A forma desta fatura passa a ser {rotuloForma(meioAtivo)}; valor e vencimento continuam os mesmos.</p>
                    )}
                  </motion.div>
                </AnimatePresence>

                {(erro || (fatura.cardCharge === 'failed' && fatura.cardChargeError)) && (
                  <p role="alert" className="flex items-start gap-2 rounded-lg border border-red/40 bg-red/5 px-3 py-2 text-[13px] text-red-soft">
                    <ShieldAlert className="mt-px size-4 flex-none" /> {erro ?? fatura.cardChargeError}
                  </p>
                )}
              </form>
            )}

            <div className="flex flex-wrap items-center gap-2">
              {fatura.invoiceUrl && (
                <Button asChild variant="outline">
                  <a href={fatura.invoiceUrl} target="_blank" rel="noopener noreferrer">
                    {emAberto ? '2ª via no provedor' : 'Ver fatura'} <ExternalLink className="size-3.5" />
                  </a>
                </Button>
              )}
              {emAberto && (
                <Button type="button" variant="ghost" onClick={() => void refetch()} disabled={isFetching}>
                  <RefreshCw className={cn('size-3.5', isFetching && 'animate-spin')} />
                  Atualizar
                </Button>
              )}
            </div>

            <HistoricoFatura eventos={fatura.history} />

            {emAberto && (
              <p className="text-[11.5px] text-muted-2" aria-live="polite">
                {acompanhando
                  ? 'Acompanhando o pagamento: esta tela atualiza sozinha quando o provedor confirmar.'
                  : 'Use “Atualizar” para ver se o pagamento já foi confirmado.'}
              </p>
            )}
          </div>
        )}
      </DialogContent>
    </Dialog>
  )
}
