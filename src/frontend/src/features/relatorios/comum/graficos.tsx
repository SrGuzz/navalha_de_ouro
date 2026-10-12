import { parseISO } from 'date-fns'
import { cn } from '@/lib/utils'
import { DIAS_CURTOS } from './formato'

/** Linha pequena de tendência (6 meses, por exemplo), com o último ponto em destaque. */
export function Spark({ valores, rotulo }: { valores: number[]; rotulo: string }) {
  if (valores.length < 2) return null
  const W = 84
  const H = 24
  const min = Math.min(...valores)
  const max = Math.max(...valores)
  const x = (i: number) => 2 + (i / (valores.length - 1)) * (W - 6)
  const y = (v: number) => H - 3 - ((v - min) / (max - min || 1)) * (H - 6)
  const ult = valores.length - 1
  return (
    <svg viewBox={`0 0 ${W} ${H}`} width={W} height={H} role="img" aria-label={rotulo} className="inline-block align-middle">
      <title>{rotulo}</title>
      <polyline points={valores.map((v, i) => `${x(i)},${y(v)}`).join(' ')} fill="none" stroke="var(--gold)" strokeWidth={1.6} strokeLinejoin="round" />
      <circle cx={x(ult)} cy={y(valores[ult])} r={2.6} fill="var(--gold)" />
    </svg>
  )
}

/**
 * Calendário do mês com a intensidade de cada dia (mais escuro = maior valor).
 * Dias fechados ficam neutros; dias que ainda não chegaram, vazios.
 */
export function Calendario({
  dias,
  formatar,
  dica,
}: {
  dias: { dia: string; valor: number | null; aberto: boolean }[]
  formatar: (v: number) => string
  dica: (dia: string, v: number | null) => string
}) {
  if (dias.length === 0) return null
  const maior = Math.max(1, ...dias.map((d) => d.valor ?? 0))
  const primeiro = parseISO(dias[0].dia).getDay()
  return (
    <div className="grid grid-cols-7 gap-1" role="table" aria-label="Calendário do período">
      {DIAS_CURTOS.map((d) => (
        <span key={d} role="columnheader" className="pb-0.5 text-center text-[10.5px] font-semibold text-muted-2">
          {d}
        </span>
      ))}
      {Array.from({ length: primeiro }, (_, i) => (
        <span key={`v${i}`} aria-hidden />
      ))}
      {dias.map((d) => {
        const numero = Number(d.dia.slice(8, 10))
        const forca = d.valor != null ? d.valor / maior : 0
        return (
          <span
            key={d.dia}
            role="cell"
            title={dica(d.dia, d.valor)}
            className={cn(
              'flex min-h-11 flex-col justify-between rounded-md px-1.5 py-1 tabular-nums',
              !d.aberto && (d.valor ?? 0) === 0 ? 'bg-surface-3/60 text-muted-2' : forca > 0.55 ? 'text-primary-foreground' : 'text-ink',
              d.valor == null && d.aberto && 'border border-dashed border-border bg-transparent text-muted-2',
            )}
            style={d.valor != null && (d.aberto || d.valor > 0) ? { background: `color-mix(in srgb, var(--gold) ${Math.round(8 + forca * 82)}%, transparent)` } : undefined}
          >
            <span className="text-[10.5px] font-semibold">{numero}</span>
            <span className="self-end text-[10px]">{d.valor == null ? '' : !d.aberto && d.valor === 0 ? '—' : formatar(d.valor)}</span>
          </span>
        )
      })}
    </div>
  )
}
