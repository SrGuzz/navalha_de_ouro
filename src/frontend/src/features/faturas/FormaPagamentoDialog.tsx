import { useEffect, useRef, useState, type FormEvent } from 'react'
import { toast } from 'sonner'
import { Barcode, CreditCard, Info, Loader2, QrCode } from 'lucide-react'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { ApiError, mensagemErro } from '@/lib/http'
import { cn } from '@/lib/utils'
import { useUpdatePaymentMethod, type BillingProfile, type BillingType, type CardInput, type PaymentMethod } from './api'

const OPCOES: { valor: BillingType; titulo: string; texto: string; icone: typeof QrCode }[] = [
  { valor: 'PIX', titulo: 'PIX', texto: 'A fatura chega com QR Code e código copia e cola. Confirmação em instantes.', icone: QrCode },
  { valor: 'BOLETO', titulo: 'Boleto', texto: 'Linha digitável e PDF. A compensação leva até 3 dias úteis.', icone: Barcode },
  { valor: 'CREDIT_CARD', titulo: 'Cartão de crédito', texto: 'Cobrança automática a cada vencimento, no cartão autorizado.', icone: CreditCard },
]

const CARTAO_VAZIO: CardInput = { number: '', holderName: '', expiryMonth: '', expiryYear: '', ccv: '' }

function formatarNumero(v: string) {
  return v.replace(/\D/g, '').slice(0, 19).replace(/(\d{4})(?=\d)/g, '$1 ')
}

function errosDoCartao(c: CardInput): Partial<Record<keyof CardInput, string>> {
  const e: Partial<Record<keyof CardInput, string>> = {}
  const num = c.number.replace(/\D/g, '')
  if (num.length < 13) e.number = 'Número do cartão incompleto.'
  if (c.holderName.trim().length < 3) e.holderName = 'Nome como está no cartão.'
  const mes = Number(c.expiryMonth)
  if (!(mes >= 1 && mes <= 12)) e.expiryMonth = 'Mês inválido.'
  const ano = Number(c.expiryYear.length === 2 ? `20${c.expiryYear}` : c.expiryYear)
  const agora = new Date()
  if (!ano || ano < agora.getFullYear() || (ano === agora.getFullYear() && mes < agora.getMonth() + 1)) e.expiryYear = 'Validade vencida ou inválida.'
  if (!/^\d{3,4}$/.test(c.ccv)) e.ccv = 'CVV inválido.'
  return e
}

/**
 * Forma de pagamento das PRÓXIMAS mensalidades. Cartão exige consentimento
 * explícito para cobrança automática; um cartão salvo nunca substitui PIX/boleto
 * sem que o dono escolha cartão aqui. Os dados do cartão vivem só neste
 * formulário (vão direto para tokenização no servidor) e são apagados ao fechar.
 */
export function FormaPagamentoDialog({
  open,
  onOpenChange,
  atual,
  perfil,
  onCompletarDados,
}: {
  open: boolean
  onOpenChange: (v: boolean) => void
  atual: PaymentMethod | undefined
  perfil: BillingProfile | undefined
  onCompletarDados: () => void
}) {
  const salvar = useUpdatePaymentMethod()
  const enviando = useRef(false)
  const [forma, setForma] = useState<BillingType>('PIX')
  const [usarSalvo, setUsarSalvo] = useState(true)
  const [cartao, setCartao] = useState<CardInput>(CARTAO_VAZIO)
  const [consentimento, setConsentimento] = useState(false)
  const [tentou, setTentou] = useState(false)
  const [erroGeral, setErroGeral] = useState<string | null>(null)

  useEffect(() => {
    if (!open) {
      setCartao(CARTAO_VAZIO) // nunca guarda dado de cartão fora do formulário aberto
      return
    }
    setForma(atual?.preferred ?? 'PIX')
    setUsarSalvo(!!atual?.card)
    setConsentimento(false)
    setTentou(false)
    setErroGeral(null)
  }, [open, atual])

  const temSalvo = !!atual?.card
  const cartaoNovo = forma === 'CREDIT_CARD' && (!temSalvo || !usarSalvo)
  const errosCartao = cartaoNovo ? errosDoCartao(cartao) : {}
  const precisaDados = forma === 'CREDIT_CARD' && !perfil?.complete
  const semMudanca = forma === atual?.preferred && forma !== 'CREDIT_CARD'
  const pendente = salvar.isPending

  function enviar(e: FormEvent) {
    e.preventDefault()
    if (enviando.current || pendente) return
    setTentou(true)
    setErroGeral(null)
    if (precisaDados) return
    if (forma === 'CREDIT_CARD' && !consentimento) return
    if (Object.keys(errosCartao).length) return

    enviando.current = true
    salvar.mutate(
      {
        billingType: forma,
        consent: forma === 'CREDIT_CARD' ? consentimento : undefined,
        card: cartaoNovo ? { ...cartao, number: cartao.number.replace(/\D/g, '') } : undefined,
      },
      {
        onSuccess: (r) => {
          toast.success(r.message)
          onOpenChange(false)
        },
        onError: (err) => {
          // Mantém a escolha e os dados não sensíveis; o CVV é sempre redigitado.
          setCartao((c) => ({ ...c, ccv: '' }))
          setErroGeral(err instanceof ApiError && err.status === 409 ? err.message : mensagemErro(err))
        },
        onSettled: () => {
          enviando.current = false
        },
      },
    )
  }

  const erroCampo = (campo: keyof CardInput) =>
    tentou && errosCartao[campo] ? (
      <p id={`fp-${campo}-erro`} className="mt-1 text-[12px] text-red-soft">
        {errosCartao[campo]}
      </p>
    ) : null
  const aria = (campo: keyof CardInput) => ({
    id: `fp-${campo}`,
    'aria-invalid': (tentou && !!errosCartao[campo]) || undefined,
    'aria-describedby': tentou && errosCartao[campo] ? `fp-${campo}-erro` : undefined,
    disabled: pendente,
  })

  return (
    <Dialog open={open} onOpenChange={(v) => !pendente && onOpenChange(v)}>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-[520px]">
        <DialogHeader>
          <DialogTitle className="font-display text-lg">Forma de pagamento</DialogTitle>
          <DialogDescription>Vale para as próximas mensalidades. Faturas já emitidas mantêm a forma original.</DialogDescription>
        </DialogHeader>

        <form noValidate onSubmit={enviar} className="flex flex-col gap-4" aria-busy={pendente || undefined}>
          <div role="radiogroup" aria-label="Forma de pagamento" className="grid gap-2">
            {OPCOES.map((o) => {
              const Icone = o.icone
              const ativo = forma === o.valor
              return (
                <button
                  key={o.valor}
                  type="button"
                  role="radio"
                  aria-checked={ativo}
                  disabled={pendente}
                  onClick={() => {
                    setForma(o.valor)
                    setErroGeral(null)
                  }}
                  className={cn(
                    'flex items-start gap-3 rounded-xl border p-3 text-left transition-colors focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none',
                    ativo ? 'border-gold bg-gold/5' : 'border-border hover:border-foreground/30',
                  )}
                >
                  <span className={cn('mt-0.5 flex size-8 flex-none items-center justify-center rounded-lg border', ativo ? 'border-gold text-gold' : 'border-border text-muted-2')}>
                    <Icone className="size-4" />
                  </span>
                  <span className="min-w-0">
                    <span className="block text-[13.5px] font-semibold text-ink">
                      {o.titulo}
                      {atual?.preferred === o.valor && <span className="ml-2 text-[11px] font-normal text-muted-2">atual</span>}
                    </span>
                    <span className="block text-[12.5px] text-muted-foreground">{o.texto}</span>
                  </span>
                </button>
              )
            })}
          </div>

          {forma === 'CREDIT_CARD' && precisaDados && (
            <div role="alert" className="rounded-xl border border-gold/40 bg-gold/5 p-3 text-[13px] text-foreground/90">
              Para cobrar no cartão, complete antes os dados de cobrança (nome, CPF/CNPJ, CEP e telefone do titular).
              <Button type="button" size="sm" variant="outline" className="mt-2.5" onClick={onCompletarDados}>
                Completar dados de cobrança
              </Button>
            </div>
          )}

          {forma === 'CREDIT_CARD' && !precisaDados && (
            <div className="flex flex-col gap-3">
              {temSalvo && (
                <div role="radiogroup" aria-label="Qual cartão usar" className="flex flex-wrap gap-2">
                  {[
                    { v: true, t: `Usar ${atual?.card?.brand ?? 'cartão'} •••• ${atual?.card?.last4 ?? ''}` },
                    { v: false, t: 'Cadastrar outro cartão' },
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
                <div className="grid gap-3">
                  <div>
                    <Label htmlFor="fp-number" className="mb-1.5 text-xs font-semibold">Número do cartão</Label>
                    <Input inputMode="numeric" autoComplete="cc-number" placeholder="0000 0000 0000 0000" maxLength={23} value={cartao.number}
                      onChange={(e) => setCartao((c) => ({ ...c, number: formatarNumero(e.target.value) }))} {...aria('number')} />
                    {erroCampo('number')}
                  </div>
                  <div>
                    <Label htmlFor="fp-holderName" className="mb-1.5 text-xs font-semibold">Nome impresso no cartão</Label>
                    <Input autoComplete="cc-name" className="uppercase" value={cartao.holderName}
                      onChange={(e) => setCartao((c) => ({ ...c, holderName: e.target.value.toUpperCase() }))} {...aria('holderName')} />
                    {erroCampo('holderName')}
                  </div>
                  <div className="grid grid-cols-3 gap-3">
                    <div>
                      <Label htmlFor="fp-expiryMonth" className="mb-1.5 text-xs font-semibold">Mês</Label>
                      <Input inputMode="numeric" autoComplete="cc-exp-month" placeholder="MM" maxLength={2} value={cartao.expiryMonth}
                        onChange={(e) => setCartao((c) => ({ ...c, expiryMonth: e.target.value.replace(/\D/g, '') }))} {...aria('expiryMonth')} />
                      {erroCampo('expiryMonth')}
                    </div>
                    <div>
                      <Label htmlFor="fp-expiryYear" className="mb-1.5 text-xs font-semibold">Ano</Label>
                      <Input inputMode="numeric" autoComplete="cc-exp-year" placeholder="AAAA" maxLength={4} value={cartao.expiryYear}
                        onChange={(e) => setCartao((c) => ({ ...c, expiryYear: e.target.value.replace(/\D/g, '') }))} {...aria('expiryYear')} />
                      {erroCampo('expiryYear')}
                    </div>
                    <div>
                      <Label htmlFor="fp-ccv" className="mb-1.5 text-xs font-semibold">CVV</Label>
                      <Input inputMode="numeric" autoComplete="cc-csc" type="password" maxLength={4} value={cartao.ccv}
                        onChange={(e) => setCartao((c) => ({ ...c, ccv: e.target.value.replace(/\D/g, '') }))} {...aria('ccv')} />
                      {erroCampo('ccv')}
                    </div>
                  </div>
                </div>
              )}

              <label className={cn('flex items-start gap-2.5 rounded-xl border p-3 text-[12.5px]', tentou && !consentimento ? 'border-red/50' : 'border-border')}>
                <input
                  type="checkbox"
                  className="mt-0.5 size-4 accent-[var(--gold)]"
                  checked={consentimento}
                  disabled={pendente}
                  onChange={(e) => setConsentimento(e.target.checked)}
                  aria-describedby={tentou && !consentimento ? 'fp-consent-erro' : undefined}
                />
                <span>
                  Autorizo a cobrança automática da mensalidade neste cartão a cada vencimento, no valor do plano contratado, até que eu altere a forma de pagamento ou cancele.
                  {tentou && !consentimento && (
                    <span id="fp-consent-erro" className="mt-1 block text-red-soft">Marque a autorização para usar o cartão.</span>
                  )}
                </span>
              </label>
            </div>
          )}

          <p className="flex items-start gap-2 text-[12px] text-muted-foreground">
            <Info className="mt-px size-3.5 flex-none" />
            Trocar a forma não gera cobrança nova. O cartão é validado pelo provedor de pagamento; guardamos só bandeira e últimos 4 dígitos.
          </p>

          {erroGeral && (
            <p role="alert" className="rounded-lg border border-red/40 bg-red/5 px-3 py-2 text-[13px] text-red-soft">
              {erroGeral}
            </p>
          )}

          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => onOpenChange(false)} disabled={pendente}>
              Cancelar
            </Button>
            <Button type="submit" disabled={pendente || semMudanca || precisaDados} aria-busy={pendente || undefined} className="bg-gold text-primary-foreground hover:bg-gold-hover">
              {pendente && <Loader2 className="size-4 animate-spin" />}
              {pendente ? (cartaoNovo ? 'Validando cartão…' : 'Salvando…') : 'Salvar forma de pagamento'}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}
