import '@fontsource/sora/600.css'
import '@fontsource/space-grotesk/700.css'
import { cn } from '@/lib/utils'

/**
 * Logotipos do Navalha (conceito "Grade") e da AW Code (conceito "Sinal"),
 * em SVG a partir das referências de identidade. Cada um tem nome acessível
 * próprio: o "N" e o "AW" são desenho, o texto ao lado só completa a palavra.
 */

const OURO = '#C9A227'
const CLARO = '#F3F5F9'
const CELULA_LIVRE = '#363636'

/** Agenda 4×4: as células ocupadas desenham o N; a dourada é o próximo horário. */
const CELULAS_DO_N = [
  [2, 2],
  [2, 18],
  [2, 34],
  [2, 50],
  [18, 18],
  [50, 2],
  [50, 18],
  [50, 34],
  [50, 50],
] as const
const CELULAS_LIVRES = [
  [18, 2],
  [34, 2],
  [34, 18],
  [18, 34],
  [18, 50],
  [34, 50],
] as const

/** Abaixo de 32 px, a versão simplificada: sem as células livres e com cantos menores. */
function SimboloN({ tamanho }: { tamanho: number }) {
  const completo = tamanho >= 32
  const rx = completo ? 3 : 2
  const celula = ([x, y]: readonly [number, number]) => <rect key={`${x}-${y}`} x={x} y={y} width="12" height="12" rx={rx} />
  return (
    <svg aria-hidden focusable="false" width={tamanho} height={tamanho} viewBox="2 2 60 60" className="shrink-0">
      {completo && <g fill={CELULA_LIVRE}>{CELULAS_LIVRES.map(celula)}</g>}
      <g fill={CLARO}>{CELULAS_DO_N.map(celula)}</g>
      <rect x="34" y="34" width="12" height="12" rx={rx} fill={OURO} />
    </svg>
  )
}

/** "Navalha": o símbolo é o N, o texto completa "avalha". `tamanho` é o corpo do texto em px. */
export function NavalhaLogo({ tamanho = 26, className }: { tamanho?: number; className?: string }) {
  return (
    <span role="img" aria-label="Navalha" className={cn('inline-flex items-baseline', className)} style={{ gap: tamanho * 0.075 }}>
      <SimboloN tamanho={Math.round(tamanho * 0.7)} />
      <span
        aria-hidden
        className="leading-none font-bold tracking-[-0.03em]"
        style={{ fontFamily: "'Space Grotesk', sans-serif", fontSize: tamanho, color: CLARO }}
      >
        avalha
      </span>
    </span>
  )
}

/** A e W num só traço contínuo; o ponto dourado só a partir de 32 px. */
function SimboloAW({ largura }: { largura: number }) {
  const traco = largura >= 64 ? 7.5 : largura >= 48 ? 6.5 : largura >= 32 ? 7 : largura >= 24 ? 7.5 : 8.5
  return (
    <svg aria-hidden focusable="false" width={largura} height={(largura * 40) / 64} viewBox="0 12 64 40" className="shrink-0">
      <polyline
        points="4,48 15.2,16 26.4,48 37.6,16 48.8,48 60,16"
        fill="none"
        stroke="#F5F6F8"
        strokeWidth={traco}
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      {largura >= 32 && <circle cx="15.2" cy="42" r="3.2" fill={OURO} />}
    </svg>
  )
}

/** "AW Code": o símbolo já é o AW, ao lado vem só "Code". `tamanho` é o corpo do texto em px. */
export function AwCodeLogo({ tamanho = 28, className }: { tamanho?: number; className?: string }) {
  return (
    <span role="img" aria-label="AW Code" className={cn('inline-flex items-baseline', className)} style={{ gap: tamanho * 0.28 }}>
      <SimboloAW largura={Math.round(tamanho * 1.15)} />
      <span
        aria-hidden
        className="leading-none font-semibold tracking-[-0.025em]"
        style={{ fontFamily: "'Sora', sans-serif", fontSize: tamanho, color: '#F5F6F8' }}
      >
        Code
      </span>
    </span>
  )
}
