/* Estilo comum dos gráficos (Recharts) e formatação dos eixos. */

/** Cores das séries, sempre nesta ordem (identidade, nunca o ranking). */
export const CORES_SERIES = ['var(--gold)', 'var(--blue)', 'var(--green)', 'var(--amber)', 'var(--muted-2)']

/** Tooltip dos gráficos (Recharts) nas cores do tema. */
export const DICA = {
  contentStyle: { background: 'var(--popover)', border: '1px solid var(--border)', color: 'var(--popover-foreground)', borderRadius: 8, fontSize: 12 },
  cursor: { fill: 'var(--highlight-soft)' },
}

export const EIXO = { tickLine: false, axisLine: false, tick: { fill: 'var(--muted-2)', fontSize: 11 } } as const

/** "48.680" → "48,7 mil"; abaixo de mil, o valor inteiro. */
export function milhares(v: number): string {
  return Math.abs(v) >= 1000 ? `${(v / 1000).toLocaleString('pt-BR', { maximumFractionDigits: 1 })} mil` : v.toLocaleString('pt-BR', { maximumFractionDigits: 0 })
}
