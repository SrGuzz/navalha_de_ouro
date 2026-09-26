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
 * Pré-visualização do cartão enquanto o cliente digita: frente com bandeira,
 * número, titular e validade; verso com o CVV (mascarado) quando `verso`.
 * Puramente visual (aria-hidden) — os dados vivem nos campos do formulário e
 * nada daqui é salvo.
 */
export function CartaoVisual({ numero, nome, validade, cvv, verso = false, className }: CartaoVisualProps) {
  const bandeira = detectarBandeira(numero)
  const face = 'absolute inset-0 rounded-2xl p-4 text-white shadow-lg [backface-visibility:hidden]'
  const fundo = 'bg-[linear-gradient(135deg,#17171b_0%,#242019_55%,#3a2f17_100%)] ring-1 ring-[#c9a227]/35'

  return (
    <div
      aria-hidden="true"
      data-testid="cartao-visual"
      data-lado={verso ? 'verso' : 'frente'}
      className={cn('mx-auto aspect-[1.586] w-full max-w-80 [perspective:1000px]', className)}
    >
      <div
        className={cn(
          'relative size-full transition-transform duration-500 [transform-style:preserve-3d]',
          verso && '[transform:rotateY(180deg)]',
        )}
      >
        {/* Frente */}
        <div className={cn(face, fundo, 'flex flex-col justify-between')}>
          <div className="flex items-start justify-between">
            <div className="h-7 w-9 rounded-md bg-[linear-gradient(135deg,#e8cf7a,#b8912e)] opacity-90" />
            <div data-testid="cartao-visual-bandeira" className="text-sm font-extrabold tracking-wide text-[#e8cf7a] italic">
              {bandeira ?? ''}
            </div>
          </div>
          <div className="font-mono text-[17px] tracking-[0.12em] tabular-nums sm:text-lg">{numeroExibido(numero)}</div>
          <div className="flex items-end justify-between gap-3">
            <div className="min-w-0">
              <div className="text-[8.5px] tracking-widest text-white/55 uppercase">Titular</div>
              <div className="truncate text-[12.5px] font-semibold tracking-wide uppercase">{nome.trim() || 'NOME DO TITULAR'}</div>
            </div>
            <div className="flex-none text-right">
              <div className="text-[8.5px] tracking-widest text-white/55 uppercase">Validade</div>
              <div className="font-mono text-[12.5px] font-semibold">{validade || 'MM/AA'}</div>
            </div>
          </div>
        </div>

        {/* Verso */}
        <div className={cn(face, fundo, 'flex flex-col [transform:rotateY(180deg)]')}>
          <div className="-mx-4 mt-2 h-9 bg-black/85" />
          <div className="mt-4 flex items-center gap-2">
            <div className="h-7 flex-1 rounded bg-white/85" />
            <div className="flex h-7 w-14 items-center justify-center rounded bg-white font-mono text-sm font-bold text-[#17171b]">
              {cvv ? '•'.repeat(cvv.length) : 'CVV'}
            </div>
          </div>
          <div className="mt-auto text-right text-[11px] font-extrabold text-[#e8cf7a] italic">{bandeira ?? ''}</div>
        </div>
      </div>
    </div>
  )
}
