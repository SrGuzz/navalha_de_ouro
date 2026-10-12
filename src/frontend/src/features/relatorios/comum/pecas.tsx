import type { ReactNode } from 'react'
import { Link } from 'react-router-dom'
import { initials } from '@/lib/format'
import { cn } from '@/lib/utils'

const numero = (n: number, casas = 1) => n.toLocaleString('pt-BR', { maximumFractionDigits: casas })

/* ------------------------------------------------------------------ peças */

export type Tom = 'ok' | 'alerta' | 'ruim' | 'info' | 'neutro' | 'destaque'

const TOM_TEXTO: Record<Tom, string> = {
  ok: 'text-green-soft',
  alerta: 'text-amber',
  ruim: 'text-red-soft',
  info: 'text-blue-soft',
  neutro: 'text-muted-foreground',
  destaque: 'text-ink-gold',
}
const TOM_FUNDO: Record<Tom, string> = {
  ok: 'bg-green/12 text-green-soft',
  alerta: 'bg-amber/12 text-amber',
  ruim: 'bg-red/12 text-red-soft',
  info: 'bg-blue/12 text-blue-soft',
  neutro: 'bg-surface-3 text-muted-foreground',
  destaque: 'bg-gold/12 text-ink-gold',
}
const TOM_BARRA: Record<Tom, string> = {
  ok: 'bg-green',
  alerta: 'bg-amber',
  ruim: 'bg-red',
  info: 'bg-blue',
  neutro: 'bg-muted-2/60',
  destaque: 'bg-gold',
}

export function Pill({ tom = 'neutro', children }: { tom?: Tom; children: ReactNode }) {
  return <span className={cn('inline-block rounded-full px-2.5 py-0.5 text-[11px] font-semibold whitespace-nowrap', TOM_FUNDO[tom])}>{children}</span>
}

export interface Indicador {
  rotulo: string
  valor: ReactNode
  detalhe?: ReactNode
  tom?: Tom
}

/** Colunas por quantidade, para não sobrar um indicador sozinho na última linha. */
const COLUNAS_KPI: Record<number, string> = {
  5: 'md:grid-cols-3 lg:grid-cols-5',
  6: 'md:grid-cols-3 xl:grid-cols-6',
}

export function Kpis({ itens }: { itens: Indicador[] }) {
  return (
    <div
      className={cn(
        'grid grid-cols-2 gap-2.5 [&>*:last-child:nth-child(odd)]:col-span-2 md:[&>*:last-child:nth-child(odd)]:col-span-1',
        COLUNAS_KPI[itens.length] ?? 'md:grid-cols-[repeat(auto-fit,minmax(150px,1fr))]',
      )}
    >
      {itens.map((k) => (
        <div key={k.rotulo} className="min-w-0 rounded-xl border border-border bg-surface-2 px-3.5 py-3">
          <div className="text-[11.5px] text-muted-foreground">{k.rotulo}</div>
          <div className={cn('mt-0.5 text-[21px] leading-tight font-bold tabular-nums', k.tom ? TOM_TEXTO[k.tom] : 'text-ink')}>{k.valor}</div>
          {k.detalhe && <div className="mt-0.5 text-[11.5px] leading-snug text-muted-2">{k.detalhe}</div>}
        </div>
      ))}
    </div>
  )
}

/** "+6 vs. período anterior" com cor: subir é bom (ou ruim, com `inverter`). */
export function Variacao({ atual, anterior, inverter = false, sufixo = '' }: { atual: number; anterior: number; inverter?: boolean; sufixo?: string }) {
  const dif = atual - anterior
  if (dif === 0) return <span>igual ao período anterior</span>
  const bom = inverter ? dif < 0 : dif > 0
  return (
    <span>
      <span className={cn('font-semibold', bom ? 'text-green-soft' : 'text-red-soft')}>
        {dif > 0 ? '+' : '−'}
        {numero(Math.abs(dif))}
        {sufixo}
      </span>{' '}
      vs. período anterior
    </span>
  )
}

/** "+7% vs. período anterior" (em %, para valores em reais). Sem base de comparação, não mostra nada. */
export function VariacaoPct({ atual, anterior, inverter = false, texto = 'vs. período anterior' }: { atual: number; anterior: number; inverter?: boolean; texto?: string }) {
  if (!anterior) return null
  const pct = ((atual - anterior) / Math.abs(anterior)) * 100
  if (Math.abs(pct) < 0.5) return <span>igual ao período anterior</span>
  const bom = inverter ? pct < 0 : pct > 0
  return (
    <span>
      <span className={cn('font-semibold', bom ? 'text-green-soft' : 'text-red-soft')}>
        {pct > 0 ? '+' : '−'}
        {numero(Math.abs(pct), 0)}%
      </span>{' '}
      {texto}
    </span>
  )
}

export function Cartao({
  titulo,
  subtitulo,
  acao,
  children,
  corpo = true,
  className,
}: {
  titulo: string
  subtitulo?: ReactNode
  acao?: ReactNode
  children: ReactNode
  /** false: o conteúdo (uma tabela) encosta nas bordas. */
  corpo?: boolean
  className?: string
}) {
  return (
    <section className={cn('min-w-0 overflow-hidden rounded-xl border border-border bg-surface-2', className)}>
      <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1 px-4 pt-3.5 pb-2.5">
        <div className="min-w-0">
          <h3 className="text-[13.5px] font-semibold text-ink">{titulo}</h3>
          {subtitulo && <p className="text-[11.5px] text-muted-2">{subtitulo}</p>}
        </div>
        {acao}
      </div>
      {corpo ? <div className="px-4 pb-4">{children}</div> : <div className="border-t border-border">{children}</div>}
    </section>
  )
}

export function Vazio({ children = 'Sem dados no período.' }: { children?: ReactNode }) {
  return <div className="px-4 py-7 text-center text-[12.5px] text-muted-foreground">{children}</div>
}

export interface Barra {
  nome: string
  valor: number
  rotulo: string
  tom?: Tom
  /** Texto do tooltip (padrão: nome e rótulo). */
  dica?: string
}

/** Barras horizontais numa escala só (a maior ocupa a largura, ou `max`). */
export function Barras({ itens, max }: { itens: Barra[]; max?: number }) {
  const maior = max ?? Math.max(0, ...itens.map((b) => b.valor))
  if (itens.length === 0 || maior === 0) return <Vazio />
  return (
    <ul className="flex flex-col gap-2.5">
      {itens.map((b) => (
        <li key={b.nome} title={b.dica ?? `${b.nome}: ${b.rotulo}`} className="grid grid-cols-[minmax(84px,38%)_minmax(0,1fr)_auto] items-center gap-2.5 text-[12.5px]">
          <span className="truncate text-foreground/90">{b.nome}</span>
          <span className="h-2.5 overflow-hidden rounded-full bg-surface-3" aria-hidden>
            <span className={cn('block h-full rounded-full', TOM_BARRA[b.tom ?? 'destaque'])} style={{ width: `${b.valor > 0 ? Math.max(3, (b.valor / maior) * 100) : 0}%` }} />
          </span>
          <span className="min-w-14 text-right font-semibold text-ink tabular-nums">{b.rotulo}</span>
        </li>
      ))}
    </ul>
  )
}

/** Mapa de calor: quanto mais escuro, maior o valor (escala do maior valor, ou `max`). */
export function Calor({
  colunas,
  linhas,
  max,
  formatar = (v) => String(v),
  rotuloCanto = '',
}: {
  colunas: string[]
  linhas: { rotulo: ReactNode; valores: (number | null)[]; extra?: ReactNode }[]
  max?: number
  formatar?: (v: number) => string
  rotuloCanto?: string
}) {
  const maior = max ?? Math.max(1, ...linhas.flatMap((l) => l.valores.filter((v): v is number => v != null)))
  return (
    <div className="overflow-x-auto">
      <table className="w-full border-separate border-spacing-1 text-[11.5px]">
        <thead>
          <tr>
            <th className="text-left font-semibold text-muted-2">{rotuloCanto}</th>
            {colunas.map((c) => (
              <th key={c} className="px-1 text-center font-semibold whitespace-nowrap text-muted-2">
                {c}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {linhas.map((l, i) => (
            <tr key={i}>
              <td className="pr-2 whitespace-nowrap text-muted-foreground">{l.rotulo}</td>
              {colunas.map((c, j) => {
                const v = l.valores[j]
                if (v == null) return <td key={c} className="h-8 min-w-11 rounded-md bg-surface-3/60" aria-label="sem dado" />
                const forca = maior > 0 ? v / maior : 0
                return (
                  <td
                    key={c}
                    title={`${l.rotulo && typeof l.rotulo === 'string' ? `${l.rotulo} · ` : ''}${c}: ${formatar(v)}`}
                    className={cn('h-8 min-w-11 rounded-md text-center font-semibold tabular-nums', forca > 0.55 ? 'text-primary-foreground' : 'text-ink')}
                    style={{ background: `color-mix(in srgb, var(--gold) ${Math.round(6 + forca * 84)}%, transparent)` }}
                  >
                    {formatar(v)}
                  </td>
                )
              })}
              {l.extra !== undefined && <td className="pl-2 text-right whitespace-nowrap text-muted-2">{l.extra}</td>}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}

/** No celular, cada linha vira um cartão: rótulo da coluna sobre o valor. */
const ROTULO_EMPILHADO =
  'max-md:before:mb-0.5 max-md:before:block max-md:before:text-[10px] max-md:before:font-semibold max-md:before:tracking-wide max-md:before:text-muted-2 max-md:before:uppercase max-md:before:content-[attr(data-rotulo)]'

/**
 * `empilhar`: no celular a tabela não rola para o lado — cada linha vira um cartão, para não
 * esconder à direita o que importa (como os botões de ação). A primeira coluna (quem) e as
 * colunas sem título (ações) ocupam a largura toda.
 */
export function Tabela({
  cabecalho,
  linhas,
  vazio,
  alinharDireita = [],
  empilhar = false,
}: {
  cabecalho: string[]
  linhas: ReactNode[][]
  vazio?: ReactNode
  alinharDireita?: number[]
  empilhar?: boolean
}) {
  if (linhas.length === 0) return <Vazio>{vazio}</Vazio>
  return (
    <div className={empilhar ? 'md:overflow-x-auto' : 'overflow-x-auto'}>
      <table className={cn('w-full text-[12.5px]', empilhar && 'max-md:block')}>
        <thead className={cn(empilhar && 'max-md:hidden')}>
          <tr className="bg-surface-1/70 text-[10.5px] font-semibold tracking-wide text-muted-2 uppercase">
            {cabecalho.map((c, i) => (
              <th key={`${c}-${i}`} className={cn('px-4 py-2 whitespace-nowrap', alinharDireita.includes(i) ? 'text-right' : 'text-left')}>
                {c}
              </th>
            ))}
          </tr>
        </thead>
        <tbody className={cn(empilhar && 'max-md:block')}>
          {linhas.map((l, i) => (
            <tr key={i} className={cn('border-t border-border/60', empilhar && 'max-md:grid max-md:grid-cols-2 max-md:gap-x-3 max-md:gap-y-2.5 max-md:px-4 max-md:py-3')}>
              {l.map((c, j) => {
                const inteira = j === 0 || !cabecalho[j]
                return (
                  <td
                    key={j}
                    data-rotulo={empilhar && !inteira ? cabecalho[j] : undefined}
                    className={cn(
                      'px-4 py-2.5 align-middle',
                      alinharDireita.includes(j) ? 'text-right tabular-nums' : '',
                      empilhar && 'max-md:p-0 max-md:text-left',
                      empilhar && (inteira ? 'max-md:col-span-2' : ROTULO_EMPILHADO),
                    )}
                  >
                    {c}
                  </td>
                )
              })}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}

/** Nome do cliente com avatar; leva à ficha dele. */
export function Pessoa({ id, nome, sub }: { id?: string | null; nome: string; sub?: ReactNode }) {
  const conteudo = (
    <>
      <span aria-hidden className="flex size-8 flex-none items-center justify-center rounded-full border border-gold/25 bg-gold/10 text-[11px] font-bold text-gold">
        {initials(nome)}
      </span>
      <span className="min-w-0">
        <span className="block truncate font-semibold text-ink">{nome}</span>
        {sub && <span className="block truncate text-[11.5px] text-muted-2">{sub}</span>}
      </span>
    </>
  )
  return id ? (
    <Link to={`/admin/clientes/${encodeURIComponent(id)}`} className="flex min-w-40 items-center gap-2.5 hover:[&_span.block:first-child]:text-ink-gold">
      {conteudo}
    </Link>
  ) : (
    <span className="flex min-w-40 items-center gap-2.5">{conteudo}</span>
  )
}

/** Legenda de cores de um gráfico. */
export function Legenda({ itens }: { itens: { nome: string; cor: string }[] }) {
  return (
    <div className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-[11.5px] text-muted-foreground">
      {itens.map((i) => (
        <span key={i.nome} className="inline-flex items-center gap-1.5">
          <span aria-hidden className="size-2.5 rounded-sm" style={{ background: i.cor }} />
          {i.nome}
        </span>
      ))}
    </div>
  )
}

/** Explica a regra de um número (texto pequeno abaixo de um cartão). */
export function Regra({ children }: { children: ReactNode }) {
  return <p className="text-[11.5px] leading-snug text-muted-2">{children}</p>
}
