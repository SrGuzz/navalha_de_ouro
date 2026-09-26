import { useRef, type PointerEvent } from 'react'
import { LockKeyhole, Wifi } from 'lucide-react'
import { cn } from '@/lib/utils'

/** Bandeira pelo início do número (só para exibição — quem valida é o Asaas). */
function detectarBandeira(numero: string): string | null {
  const d = numero.replace(/\D/g, '')
  if (!d) return null
  if (/^(4011|4312|4389|4514|4576|5041|5066|5067|509|6277|6362|6363|650|6516|6550)/.test(d)) return 'Elo'
  if (/^(606282|3841)/.test(d)) return 'Hipercard'
  if (/^3[47]/.test(d)) return 'Amex'
  if (/^3(0[0-5]|[68])/.test(d)) return 'Diners'
  if (/^(6011|65|64[4-9])/.test(d)) return 'Discover'
  if (/^(5[1-5]|2(2[2-9]|[3-6]\d|7[01]|720))/.test(d)) return 'Mastercard'
  if (/^4/.test(d)) return 'Visa'
  return null
}

/** Número em grupos de 4, completando com "•" o que ainda não foi digitado. */
function numeroExibido(numero: string): string {
  const d = numero.replace(/\D/g, '').slice(0, 16).padEnd(16, '•')
  return d.replace(/(.{4})/g, '$1 ').trim()
}

interface CartaoVisualProps {
  numero: string
  nome: string
  validade: string
  cvv: string
  /** Mostra o verso (ex.: enquanto o campo do CVV está em foco). */
  verso?: boolean
  className?: string
}

/**
 * Prévia do cartão usada em todo formulário de cartão novo (assinatura de plano,
 * pagamento de serviço e carteira): frente com bandeira, número, titular e
 * validade; verso com o CVV mascarado quando `verso`. Inclina acompanhando o
 * ponteiro. Só exibe — os dados vivem nos campos do formulário.
 * Estilos em `.payment-card-*` (index.css).
 */
export function CartaoVisual({ numero, nome, validade, cvv, verso = false, className }: CartaoVisualProps) {
  const cardRef = useRef<HTMLDivElement>(null)
  const bandeira = detectarBandeira(numero)

  function inclinar(event: PointerEvent<HTMLDivElement>) {
    if (!cardRef.current || verso) return
    const bounds = event.currentTarget.getBoundingClientRect()
    const x = (event.clientX - bounds.left) / bounds.width - 0.5
    const y = (event.clientY - bounds.top) / bounds.height - 0.5
    cardRef.current.style.setProperty('--card-rx', `${-y * 10}deg`)
    cardRef.current.style.setProperty('--card-ry', `${x * 14}deg`)
    cardRef.current.style.setProperty('--card-glow-x', `${(x + 0.5) * 100}%`)
    cardRef.current.style.setProperty('--card-glow-y', `${(y + 0.5) * 100}%`)
  }

  function endireitar() {
    cardRef.current?.style.setProperty('--card-rx', '0deg')
    cardRef.current?.style.setProperty('--card-ry', '0deg')
  }

  return (
    <div
      className={cn('payment-card-scene mx-auto w-full max-w-[370px]', className)}
      onPointerMove={inclinar}
      onPointerLeave={endireitar}
      role="img"
      aria-label="Prévia do cartão"
      data-testid="cartao-visual"
      data-lado={verso ? 'verso' : 'frente'}
    >
      <div ref={cardRef} className={cn('payment-card-tilt', verso && 'is-flipped')}>
        <div className="payment-card-face payment-card-front">
          <div className="payment-card-glow" />
          <div className="relative z-10 flex items-start justify-between">
            <div
              data-testid="cartao-visual-bandeira"
              className="payment-card-brand min-h-7 font-display text-lg tracking-[0.12em] text-[#f4df97] italic"
            >
              {bandeira ?? ''}
            </div>
            <Wifi className="payment-card-contactless rotate-90 text-[#e9cc69]/75" size={25} strokeWidth={1.7} />
          </div>
          <div className="payment-card-chip relative z-10 mt-6 h-8 w-11 rounded-md border border-[#e9cc69]/40 bg-[linear-gradient(135deg,#dcb951,#7e6114_52%,#efd77e)] shadow-inner" />
          <div className="payment-card-number relative z-10 mt-5 font-mono text-[clamp(17px,5vw,21px)] tracking-[0.12em] text-white drop-shadow-md">
            {numeroExibido(numero)}
          </div>
          <div className="payment-card-details relative z-10 mt-4 flex items-end justify-between gap-6 px-0.5 pb-1">
            <div className="min-w-0">
              <div className="payment-card-detail-label text-[8px] font-bold tracking-[0.2em] text-white/35">
                TITULAR DO CARTÃO
              </div>
              <div className="payment-card-detail-value mt-1 truncate text-[11px] font-semibold tracking-[0.1em] text-white/90 uppercase">
                {nome.trim() || 'SEU NOME'}
              </div>
            </div>
            <div className="shrink-0 text-right">
              <div className="payment-card-detail-label text-[8px] font-bold tracking-[0.2em] text-white/35">VALIDADE</div>
              <div className="payment-card-detail-value mt-1 text-[11px] font-semibold tracking-[0.1em] text-white/90">
                {validade || 'MM/AA'}
              </div>
            </div>
          </div>
        </div>

        <div className="payment-card-face payment-card-back">
          <div className="mt-6 h-11 w-full bg-black/75" />
          <div className="mx-5 mt-5 flex h-10 items-center rounded bg-[#e9e5d8] px-3 text-right">
            <span className="flex-1 font-mono text-[10px] tracking-widest text-black/25">AUTHORIZED SIGNATURE</span>
            <span className="ml-3 rounded bg-white px-2 py-1 font-mono text-xs font-bold text-black">
              {cvv ? '•'.repeat(cvv.length) : 'CVV'}
            </span>
          </div>
          <div className="mx-5 mt-5 flex items-center gap-2 text-[9px] leading-relaxed text-white/45">
            <LockKeyhole size={14} className="shrink-0 text-[#e9cc69]" />
            Seus dados são protegidos e transmitidos de forma segura.
          </div>
        </div>
      </div>
    </div>
  )
}
