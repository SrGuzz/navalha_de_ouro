import { useEffect, useRef, useState, type ReactNode } from 'react'
import { AnimatePresence, motion, useReducedMotion } from 'framer-motion'
import { toast } from 'sonner'
import { Check, Copy, CreditCard, ExternalLink, Loader2, RefreshCw, ShieldAlert } from 'lucide-react'
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Button } from '@/components/ui/button'
import { QueryError } from '@/components/shared/QueryError'
import { mensagemErro } from '@/lib/http'
import { cn } from '@/lib/utils'
import { usePayInvoiceWithCard, useInvoice, type PaymentMethod } from './api'
import { aberta, formatarData, formatarValor, rotuloForma, statusExibido } from './rotulos'

/** Acompanhamento automático limitado: depois disso, só pelo botão "Atualizar". */
const ACOMPANHAR_POR_MS = 5 * 60_000

function Copiar({ texto, rotulo }: { texto: string; rotulo: string }) {
  const [copiado, setCopiado] = useState(false)
  return (
    <Button
      type="button"
      variant="outline"
      size="sm"
      onClick={async () => {
        try {
          await navigator.clipboard.writeText(texto)
          setCopiado(true)
          window.setTimeout(() => setCopiado(false), 2000)
        } catch {
          toast.error('Não foi possível copiar. Selecione o código e copie manualmente.')
        }
      }}
      aria-label={rotulo}
    >
      {copiado ? <Check className="size-3.5 text-green" /> : <Copy className="size-3.5" />}
      {copiado ? 'Copiado' : 'Copiar'}
    </Button>
  )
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
 * Detalhe da fatura da mensalidade + 2ª via (PIX/boleto/link) e pagamento com o
 * cartão salvo. "Já paguei" não existe: a fatura só muda quando o provedor
 * confirma (webhook/consulta), e a tela acompanha por alguns minutos.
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
  const pagar = usePayInvoiceWithCard()
  const enviando = useRef(false)
  const { data: fatura, isLoading, error, refetch, isFetching } = useInvoice(faturaId, acompanhando)

  useEffect(() => {
    if (!faturaId) return
    setAcompanhando(true)
    const id = window.setTimeout(() => setAcompanhando(false), ACOMPANHAR_POR_MS)
    return () => window.clearTimeout(id)
  }, [faturaId])

  const status = fatura ? statusExibido(fatura) : null
  const emAberto = !!fatura && aberta(fatura)
  const cartao = formaPagamento?.card
  const verificando = fatura?.cardCharge === 'verifying' || fatura?.cardCharge === 'processing'
  const pendente = pagar.isPending

  function pagarComCartao() {
    if (!fatura || enviando.current || pendente) return
    enviando.current = true
    pagar.mutate(fatura.id, {
      onSuccess: (r) => {
        if (r.state === 'paid') toast.success(r.message)
        else if (r.state === 'verifying') toast.info(r.message)
        else toast.error(r.message)
        void refetch()
      },
      onError: (e) => toast.error(mensagemErro(e)),
      onSettled: () => {
        enviando.current = false
      },
    })
  }

  return (
    <Dialog open={!!faturaId} onOpenChange={(v) => !pendente && onOpenChange(v)}>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-[520px]">
        <DialogHeader>
          <DialogTitle className="font-display text-lg">Fatura da mensalidade</DialogTitle>
          <DialogDescription>Cobrança da assinatura da plataforma — não é nota fiscal.</DialogDescription>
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
                  {fatura.planName ?? 'Plano'}
                  {fatura.currentContract === false && ' · contrato anterior'}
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
              <Linha rotulo="Forma prevista">{rotuloForma(fatura.expectedMethod)}</Linha>
              {fatura.status === 'paid' && (
                <>
                  <Linha rotulo="Pago em">{formatarData(fatura.paidAt)}</Linha>
                  <Linha rotulo="Forma usada">{rotuloForma(fatura.paidMethod, 'Não informada pelo provedor')}</Linha>
                </>
              )}
              {fatura.status === 'refunded' && <Linha rotulo="Estornada em">{formatarData(fatura.refundedAt)}</Linha>}
              {fatura.status === 'cancelled' && <Linha rotulo="Cancelada em">{formatarData(fatura.cancelledAt)}</Linha>}
            </dl>

            {fatura.cardCharge === 'failed' && fatura.cardChargeError && (
              <p role="alert" className="flex items-start gap-2 rounded-lg border border-red/40 bg-red/5 px-3 py-2 text-[13px] text-red-soft">
                <ShieldAlert className="mt-px size-4 flex-none" /> {fatura.cardChargeError}
              </p>
            )}
            {verificando && (
              <p role="status" className="rounded-lg border border-sky-500/30 bg-sky-500/5 px-3 py-2 text-[13px] text-sky-200">
                Pagamento no cartão em verificação. Assim que o provedor confirmar, a fatura é atualizada — não pague de novo.
              </p>
            )}

            {emAberto && fatura.instructions.available && (
              <div className="flex flex-col gap-3">
                {fatura.instructions.pix && (
                  <section aria-label="Pagar com PIX" className="rounded-xl border border-border bg-surface-1 p-3.5">
                    <div className="mb-2 text-[13px] font-semibold text-ink">PIX</div>
                    <div className="flex flex-col items-center gap-3 sm:flex-row sm:items-start">
                      {fatura.instructions.pix.qrCode && (
                        <img
                          src={`data:image/png;base64,${fatura.instructions.pix.qrCode}`}
                          alt="QR Code PIX da fatura"
                          className="size-36 flex-none rounded-lg bg-white p-1.5"
                        />
                      )}
                      <div className="min-w-0 flex-1">
                        <div className="mb-1 text-[12px] text-muted-foreground">Código copia e cola</div>
                        <div className="max-h-20 overflow-y-auto rounded-lg border border-border bg-surface-3 p-2 font-mono text-[11px] break-all text-foreground/90">
                          {fatura.instructions.pix.copyPaste}
                        </div>
                        <div className="mt-2 flex items-center justify-between gap-2">
                          {fatura.instructions.pix.expiresAt && (
                            <span className="text-[11.5px] text-muted-2">Válido até {formatarData(fatura.instructions.pix.expiresAt.slice(0, 10))}</span>
                          )}
                          <Copiar texto={fatura.instructions.pix.copyPaste} rotulo="Copiar código PIX" />
                        </div>
                      </div>
                    </div>
                  </section>
                )}

                {fatura.instructions.boleto && (
                  <section aria-label="Pagar com boleto" className="rounded-xl border border-border bg-surface-1 p-3.5">
                    <div className="mb-2 text-[13px] font-semibold text-ink">Boleto</div>
                    <div className="rounded-lg border border-border bg-surface-3 p-2 font-mono text-[11.5px] break-all">
                      {fatura.instructions.boleto.digitableLine}
                    </div>
                    <div className="mt-2 flex flex-wrap items-center justify-between gap-2">
                      <span className="text-[11.5px] text-muted-2">A confirmação do boleto leva até 3 dias úteis.</span>
                      <div className="flex gap-2">
                        <Copiar texto={fatura.instructions.boleto.digitableLine} rotulo="Copiar linha digitável" />
                        {fatura.instructions.boleto.url && (
                          <Button asChild size="sm" variant="outline">
                            <a href={fatura.instructions.boleto.url} target="_blank" rel="noopener noreferrer">
                              PDF <ExternalLink className="size-3.5" />
                            </a>
                          </Button>
                        )}
                      </div>
                    </div>
                  </section>
                )}
              </div>
            )}

            {emAberto && !fatura.instructions.available && !fatura.invoiceUrl && (
              <p className="text-[13px] text-muted-foreground">As instruções de pagamento ainda não estão disponíveis. Tente atualizar em instantes.</p>
            )}

            <div className="flex flex-wrap items-center gap-2">
              {emAberto && cartao && (
                <Button
                  type="button"
                  onClick={pagarComCartao}
                  disabled={pendente || verificando}
                  aria-busy={pendente || undefined}
                  className="bg-gold text-primary-foreground hover:bg-gold-hover"
                >
                  {pendente ? <Loader2 className="size-4 animate-spin" /> : <CreditCard className="size-4" />}
                  {pendente ? 'Processando…' : `Pagar com ${cartao.brand ?? 'cartão'} •••• ${cartao.last4 ?? ''}`}
                </Button>
              )}
              {fatura.invoiceUrl && (
                <Button asChild variant="outline">
                  <a href={fatura.invoiceUrl} target="_blank" rel="noopener noreferrer">
                    {emAberto ? '2ª via / outras formas' : 'Ver fatura'} <ExternalLink className="size-3.5" />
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
