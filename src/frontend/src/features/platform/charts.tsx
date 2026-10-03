import { useState, type ReactNode } from 'react'
import { Bar, BarChart, CartesianGrid, Line, LineChart, Area, AreaChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'
import { cn } from '@/lib/utils'

const SUPERFICIE = '#191919'
const GRADE = '#2c2c2a'
const EIXO = '#898781'

export interface Serie {
  chave: string
  rotulo: string
  cor: string
}

type Ponto = Record<string, string | number | null>

const tooltipStyle = {
  background: '#1d1d1d',
  border: '1px solid #2e2e2e',
  borderRadius: 8,
  fontSize: 12,
  color: '#ececea',
} as const

/** Cartão de indicador: valor atual em destaque, gráfico e alternância para tabela. */
export function ChartCard({
  titulo,
  valor,
  detalhe,
  nota,
  series,
  dados,
  formato,
  children,
  className,
}: {
  titulo: string
  valor: ReactNode
  detalhe?: ReactNode
  /** Observação abaixo do gráfico (ex.: desde quando há histórico). */
  nota?: ReactNode
  series: Serie[]
  dados: Ponto[]
  formato: (n: number) => string
  children: ReactNode
  className?: string
}) {
  const [tabela, setTabela] = useState(false)

  return (
    <section className={cn('rounded-xl border border-border bg-surface-2 p-4', className)} aria-label={titulo}>
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <h2 className="text-[11.5px] tracking-wide text-muted-2 uppercase">{titulo}</h2>
          <div className="mt-1 font-display text-2xl text-ink">{valor}</div>
          {detalhe && <div className="mt-0.5 text-[11.5px] text-muted-2">{detalhe}</div>}
        </div>
        <button
          type="button"
          onClick={() => setTabela((v) => !v)}
          aria-pressed={tabela}
          className="shrink-0 rounded-md border border-border px-2 py-1 text-[11px] text-muted-foreground hover:border-gold/60 hover:text-foreground"
        >
          {tabela ? 'Gráfico' : 'Tabela'}
        </button>
      </div>

      {series.length >= 2 && (
        <div className="mt-3 flex flex-wrap gap-x-4 gap-y-1 text-[11.5px] text-muted-foreground">
          {series.map((s) => (
            <span key={s.chave} className="flex items-center gap-1.5">
              <span className="size-2.5 rounded-sm" style={{ background: s.cor }} aria-hidden="true" />
              {s.rotulo}
            </span>
          ))}
        </div>
      )}

      <div className="mt-3">
        {tabela ? <TabelaSeries dados={dados} series={series} formato={formato} /> : children}
      </div>
      {nota && <p className="mt-2 text-[11px] leading-relaxed text-muted-2">{nota}</p>}
    </section>
  )
}

function TabelaSeries({ dados, series, formato }: { dados: Ponto[]; series: Serie[]; formato: (n: number) => string }) {
  return (
    <div className="max-h-[220px] overflow-y-auto rounded-lg border border-border">
      <table className="w-full text-[12px] tabular-nums">
        <thead className="sticky top-0 bg-surface-3 text-[10.5px] tracking-wide text-muted-2 uppercase">
          <tr>
            <th className="px-3 py-1.5 text-left font-semibold">Período</th>
            {series.map((s) => (
              <th key={s.chave} className="px-3 py-1.5 text-right font-semibold">
                {s.rotulo}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {[...dados].reverse().map((d) => (
            <tr key={String(d.label)} className="border-t border-border">
              <td className="px-3 py-1.5 text-muted-foreground">{d.label}</td>
              {series.map((s) => (
                <td key={s.chave} className="px-3 py-1.5 text-right text-foreground">
                  {d[s.chave] == null ? '—' : formato(Number(d[s.chave]))}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}

const eixos = (formato: (n: number) => string, inteiro: boolean) => (
  <>
    <CartesianGrid stroke={GRADE} vertical={false} />
    <XAxis
      dataKey="label"
      tick={{ fill: EIXO, fontSize: 11 }}
      tickLine={false}
      axisLine={{ stroke: '#383835' }}
      interval="preserveStartEnd"
      minTickGap={18}
    />
    <YAxis
      tick={{ fill: EIXO, fontSize: 11 }}
      tickLine={false}
      axisLine={false}
      width={52}
      allowDecimals={!inteiro}
      tickFormatter={(v: number) => formato(v)}
    />
  </>
)

function formatadorTooltip(series: Serie[], formato: (n: number) => string) {
  return (value: unknown, name: unknown) => {
    const s = series.find((x) => x.chave === name)
    return [value == null ? 'sem registro' : formato(Number(value)), s?.rotulo ?? String(name)]
  }
}

/** Evolução no tempo: linhas (ou área, para série única de valor). */
export function GraficoLinha({
  dados,
  series,
  formato,
  inteiro = true,
  area = false,
}: {
  dados: Ponto[]
  series: Serie[]
  formato: (n: number) => string
  inteiro?: boolean
  area?: boolean
}) {
  const tooltip = (
    <Tooltip
      contentStyle={tooltipStyle}
      formatter={formatadorTooltip(series, formato)}
      cursor={{ stroke: '#5a5a55', strokeWidth: 1 }}
    />
  )
  const ponto = (cor: string) => ({ r: 4, fill: cor, stroke: SUPERFICIE, strokeWidth: 2 })

  return (
    <ResponsiveContainer width="100%" height={200}>
      {area && series.length === 1 ? (
        <AreaChart data={dados} margin={{ top: 8, right: 8, left: 0, bottom: 0 }}>
          <defs>
            <linearGradient id={`grad-${series[0].chave}`} x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor={series[0].cor} stopOpacity={0.28} />
              <stop offset="100%" stopColor={series[0].cor} stopOpacity={0} />
            </linearGradient>
          </defs>
          {eixos(formato, inteiro)}
          {tooltip}
          <Area
            type="monotone"
            dataKey={series[0].chave}
            stroke={series[0].cor}
            strokeWidth={2}
            fill={`url(#grad-${series[0].chave})`}
            dot={false}
            activeDot={ponto(series[0].cor)}
            connectNulls={false}
            isAnimationActive={false}
          />
        </AreaChart>
      ) : (
        <LineChart data={dados} margin={{ top: 8, right: 8, left: 0, bottom: 0 }}>
          {eixos(formato, inteiro)}
          {tooltip}
          {series.map((s) => (
            <Line
              key={s.chave}
              type="monotone"
              dataKey={s.chave}
              stroke={s.cor}
              strokeWidth={2}
              dot={false}
              activeDot={ponto(s.cor)}
              connectNulls={false}
              isAnimationActive={false}
            />
          ))}
        </LineChart>
      )}
    </ResponsiveContainer>
  )
}

/** Quantidade por período: barras lado a lado ou empilhadas. */
export function GraficoBarras({
  dados,
  series,
  formato,
  inteiro = true,
  empilhado = false,
}: {
  dados: Ponto[]
  series: Serie[]
  formato: (n: number) => string
  inteiro?: boolean
  empilhado?: boolean
}) {
  return (
    <ResponsiveContainer width="100%" height={200}>
      <BarChart data={dados} margin={{ top: 8, right: 8, left: 0, bottom: 0 }} barGap={2} barCategoryGap="20%">
        {eixos(formato, inteiro)}
        <Tooltip contentStyle={tooltipStyle} formatter={formatadorTooltip(series, formato)} cursor={{ fill: 'rgba(255,255,255,0.04)' }} />
        {series.map((s, i) => (
          <Bar
            key={s.chave}
            dataKey={s.chave}
            fill={s.cor}
            stackId={empilhado ? 'pilha' : undefined}
            radius={!empilhado || i === series.length - 1 ? [4, 4, 0, 0] : 0}
            stroke={empilhado ? SUPERFICIE : undefined}
            strokeWidth={empilhado ? 2 : 0}
            maxBarSize={28}
            isAnimationActive={false}
          />
        ))}
      </BarChart>
    </ResponsiveContainer>
  )
}

/** Comparação entre categorias (barras horizontais), ex.: assinaturas por plano. */
export function GraficoCategorias({
  dados,
  serie,
  formato,
}: {
  dados: Ponto[]
  serie: Serie
  formato: (n: number) => string
}) {
  const altura = Math.max(120, dados.length * 40)
  return (
    <ResponsiveContainer width="100%" height={altura}>
      <BarChart data={dados} layout="vertical" margin={{ top: 4, right: 16, left: 0, bottom: 0 }}>
        <CartesianGrid stroke={GRADE} horizontal={false} />
        <XAxis type="number" tick={{ fill: EIXO, fontSize: 11 }} tickLine={false} axisLine={false} allowDecimals={false} />
        <YAxis type="category" dataKey="label" tick={{ fill: '#c3c2b7', fontSize: 12 }} tickLine={false} axisLine={false} width={110} />
        <Tooltip contentStyle={tooltipStyle} formatter={formatadorTooltip([serie], formato)} cursor={{ fill: 'rgba(255,255,255,0.04)' }} />
        <Bar dataKey={serie.chave} fill={serie.cor} radius={[0, 4, 4, 0]} maxBarSize={22} isAnimationActive={false} />
      </BarChart>
    </ResponsiveContainer>
  )
}
