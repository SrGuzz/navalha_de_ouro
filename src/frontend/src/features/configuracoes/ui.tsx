import { createContext, useContext, useLayoutEffect, type ReactNode } from 'react'
import { Check, Info, Loader2, Save, TriangleAlert, type LucideIcon } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Switch } from '@/components/ui/switch'
import { cn } from '@/lib/utils'

/**
 * Peças do padrão das abas de Configurações: seções com ícone, coluna de
 * resumo à direita (no desktop), notas, passos, opções em cartão, botões de
 * escolha, linhas com interruptor e a barra de ações fixa no rodapé.
 */

/** Conteúdo à esquerda e resumo à direita no desktop; empilhados no celular e no tablet. */
export function LayoutConfig({ children, resumo }: { children: ReactNode; resumo?: ReactNode }) {
  if (!resumo) return <div className="space-y-4">{children}</div>
  return (
    <div className="grid grid-cols-1 gap-4 xl:grid-cols-[minmax(0,1fr)_minmax(300px,360px)] xl:items-start">
      <div className="min-w-0 space-y-4">{children}</div>
      <aside className="min-w-0 space-y-4 xl:sticky xl:top-20">{resumo}</aside>
    </div>
  )
}

export function IconeConfig({ icone: Icone, tom = 'destaque', className }: { icone: LucideIcon; tom?: 'destaque' | 'verde'; className?: string }) {
  return (
    <span
      aria-hidden
      className={cn(
        'flex size-10 flex-none items-center justify-center rounded-lg border',
        tom === 'verde' ? 'border-green/30 bg-green/10 text-green' : 'border-gold/25 bg-gold/10 text-gold',
        className,
      )}
    >
      <Icone className="size-5" strokeWidth={1.8} />
    </span>
  )
}

/** Cartão de uma seção: ícone, título, descrição e, à direita, uma ação opcional. */
export function SecaoConfig({
  id,
  icone,
  tomIcone,
  titulo,
  selo,
  descricao,
  acao,
  children,
  className,
}: {
  id?: string
  icone: LucideIcon
  tomIcone?: 'destaque' | 'verde'
  titulo: string
  selo?: ReactNode
  descricao?: ReactNode
  acao?: ReactNode
  children?: ReactNode
  className?: string
}) {
  const idTitulo = id ? `${id}-titulo` : undefined
  return (
    <section aria-labelledby={idTitulo} className={cn('rounded-xl border border-border bg-surface-2 p-4 sm:p-5', className)}>
      <div className="flex flex-wrap items-start gap-3">
        <IconeConfig icone={icone} tom={tomIcone} />
        {/* Sem espaço para o texto (celular), a ação desce para a linha de baixo. */}
        <div className="min-w-48 flex-1 basis-0">
          <div className="flex flex-wrap items-center gap-2">
            <h2 id={idTitulo} className="text-[15px] font-bold text-ink">
              {titulo}
            </h2>
            {selo}
          </div>
          {descricao && <p className="mt-0.5 text-[12.5px] leading-snug text-muted-foreground">{descricao}</p>}
        </div>
        {acao && <div className="flex flex-none items-center gap-2">{acao}</div>}
      </div>
      {children && <div className="mt-4">{children}</div>}
    </section>
  )
}

/** Selo curto (ATIVO, CONTA CONECTADA…). */
export function SeloConfig({ tom = 'neutro', children }: { tom?: 'ok' | 'alerta' | 'neutro'; children: ReactNode }) {
  return (
    <span
      className={cn(
        'rounded-full px-2.5 py-0.5 text-[10.5px] font-bold tracking-wide',
        tom === 'ok' && 'bg-green/12 text-green-soft',
        tom === 'alerta' && 'bg-gold/15 text-ink-gold',
        tom === 'neutro' && 'bg-highlight-soft text-muted-2',
      )}
    >
      {children}
    </span>
  )
}

/** Cartão de resumo da coluna da direita. */
export function ResumoConfig({ icone, titulo, descricao, children }: { icone: LucideIcon; titulo: string; descricao?: string; children: ReactNode }) {
  return (
    <section className="rounded-xl border border-border bg-surface-2 p-4 sm:p-5">
      <div className="flex items-start gap-3">
        <IconeConfig icone={icone} />
        <div className="min-w-0">
          <h2 className="text-[15px] font-bold text-ink">{titulo}</h2>
          {descricao && <p className="mt-0.5 text-[12px] leading-snug text-muted-foreground">{descricao}</p>}
        </div>
      </div>
      <div className="mt-4">{children}</div>
    </section>
  )
}

/** Linha do resumo: ícone, rótulo, valor em destaque e um detalhe. */
export function ItemResumo({ icone: Icone, rotulo, valor, detalhe, valorAoLado }: { icone: LucideIcon; rotulo: string; valor: ReactNode; detalhe?: ReactNode; valorAoLado?: boolean }) {
  return (
    <div className="flex items-start gap-3 border-b border-border/60 py-2.5 first:pt-0 last:border-0 last:pb-0">
      <span aria-hidden className="mt-0.5 flex size-8 flex-none items-center justify-center rounded-lg bg-surface-3 text-muted-foreground">
        <Icone className="size-4" strokeWidth={1.8} />
      </span>
      <div className={cn('min-w-0 flex-1', valorAoLado && 'flex items-start justify-between gap-3')}>
        <div className="min-w-0">
          <div className="text-[11.5px] text-muted-foreground">{rotulo}</div>
          {!valorAoLado && <div className="text-[13.5px] font-bold text-ink">{valor}</div>}
          {detalhe && <div className="mt-0.5 text-[11.5px] leading-snug text-muted-2">{detalhe}</div>}
        </div>
        {valorAoLado && <div className="flex-none">{valor}</div>}
      </div>
    </div>
  )
}

/** Nota de destaque: importante (cor de destaque), atenção (âmbar) ou informação. */
export function NotaConfig({ tom = 'info', titulo, children }: { tom?: 'importante' | 'atencao' | 'info'; titulo?: string; children: ReactNode }) {
  const Icone = tom === 'atencao' ? TriangleAlert : Info
  return (
    <div
      className={cn(
        'flex items-start gap-3 rounded-xl border p-3.5 text-[12.5px] leading-relaxed',
        tom === 'importante' && 'border-gold/30 bg-gold/8',
        tom === 'atencao' && 'border-amber/40 bg-amber/8',
        tom === 'info' && 'border-border bg-surface-1/60',
      )}
    >
      <Icone className={cn('mt-0.5 size-4.5 flex-none', tom === 'atencao' ? 'text-amber' : tom === 'importante' ? 'text-gold' : 'text-muted-foreground')} aria-hidden />
      <div className="min-w-0">
        {titulo && <div className={cn('font-semibold', tom === 'atencao' ? 'text-amber' : 'text-ink')}>{titulo}</div>}
        <div className="text-muted-foreground">{children}</div>
      </div>
    </div>
  )
}

/** "Como funciona": passos numerados. */
export function PassosConfig({ titulo, icone, passos }: { titulo: string; icone: LucideIcon; passos: { titulo: string; texto: ReactNode }[] }) {
  return (
    <ResumoConfig icone={icone} titulo={titulo}>
      <ol className="space-y-3">
        {passos.map((p, i) => (
          <li key={p.titulo} className="flex items-start gap-3">
            <span aria-hidden className="flex size-6 flex-none items-center justify-center rounded-full bg-gold/12 text-[11.5px] font-bold text-gold">
              {i + 1}
            </span>
            <div className="min-w-0 text-[12.5px]">
              <div className="font-semibold text-ink">{p.titulo}</div>
              <div className="leading-snug text-muted-foreground">{p.texto}</div>
            </div>
          </li>
        ))}
      </ol>
    </ResumoConfig>
  )
}

/** Opção em cartão (escolha única), com o círculo de seleção. */
export function OpcaoCartao({
  ativo,
  onClick,
  disabled,
  titulo,
  texto,
}: {
  ativo: boolean
  onClick: () => void
  disabled?: boolean
  titulo: string
  texto?: ReactNode
}) {
  return (
    <button
      type="button"
      role="radio"
      aria-checked={ativo}
      disabled={disabled}
      onClick={onClick}
      className={cn(
        'flex items-start gap-3 rounded-xl border p-3.5 text-left transition-colors disabled:cursor-not-allowed disabled:opacity-50',
        ativo ? 'border-gold bg-gold/8' : 'border-border hover:border-gold/50',
      )}
    >
      <span
        aria-hidden
        className={cn('mt-0.5 flex size-4 flex-none items-center justify-center rounded-full border-[1.5px]', ativo ? 'border-gold' : 'border-line-strong')}
      >
        {ativo && <span className="size-2 rounded-full bg-gold" />}
      </span>
      <span className="min-w-0">
        <span className="block text-[13px] font-semibold text-ink">{titulo}</span>
        {texto && <span className="mt-0.5 block text-[11.5px] leading-snug text-muted-foreground">{texto}</span>}
      </span>
    </button>
  )
}

/** Botões de escolha lado a lado (ex.: 15 min · 20 min · 30 min). */
export function EscolhaConfig<T extends string | number>({
  opcoes,
  valor,
  onChange,
  rotulo,
  disabled,
}: {
  opcoes: { valor: T; rotulo: string }[]
  valor: T
  onChange: (v: T) => void
  rotulo: string
  disabled?: boolean
}) {
  return (
    <div role="group" aria-label={rotulo} className="flex flex-wrap gap-1.5">
      {opcoes.map((o) => {
        const on = o.valor === valor
        return (
          <button
            key={String(o.valor)}
            type="button"
            aria-pressed={on}
            disabled={disabled}
            onClick={() => onChange(o.valor)}
            className={cn(
              'rounded-lg border px-3.5 py-2 text-[12.5px] transition-colors disabled:cursor-not-allowed disabled:opacity-50',
              on ? 'border-gold bg-gold/10 font-semibold text-ink-gold' : 'border-border text-muted-foreground hover:border-gold/50 hover:text-foreground',
            )}
          >
            {o.rotulo}
          </button>
        )
      })}
    </div>
  )
}

/** Linha com ícone, título, explicação e o interruptor à direita. */
export function LinhaAlternar({
  icone: Icone,
  titulo,
  texto,
  checked,
  onCheckedChange,
  ariaLabel,
  disabled,
  id,
}: {
  icone?: LucideIcon
  titulo: string
  texto?: ReactNode
  checked: boolean
  onCheckedChange: (v: boolean) => void
  ariaLabel?: string
  disabled?: boolean
  id?: string
}) {
  return (
    <div className="flex items-start gap-3 rounded-xl border border-border bg-surface-1/50 p-3.5">
      {Icone && (
        <span aria-hidden className="mt-0.5 flex size-8 flex-none items-center justify-center rounded-lg bg-surface-3 text-muted-foreground">
          <Icone className="size-4" strokeWidth={1.8} />
        </span>
      )}
      <div className="min-w-0 flex-1">
        <label htmlFor={id} className="block text-[13px] font-semibold text-ink">
          {titulo}
        </label>
        {texto && <div className="mt-0.5 text-[11.5px] leading-snug text-muted-foreground">{texto}</div>}
      </div>
      <Switch id={id} aria-label={ariaLabel ?? titulo} checked={checked} onCheckedChange={onCheckedChange} disabled={disabled} className="mt-0.5" />
    </div>
  )
}

/**
 * A página de Configurações ouve se a aba aberta tem alterações não salvas
 * (pela barra de ações) para confirmar antes de trocar de aba.
 */
const AvisarAlteracoes = createContext<((alterado: boolean) => void) | null>(null)
export const ProvedorDeAlteracoes = AvisarAlteracoes.Provider

/**
 * Barra fixa no rodapé da aba: situação das alterações, "Cancelar" (volta ao
 * que está salvo) e o botão de salvar, com loading e sem envio duplo.
 */
export function BarraDeAcoes({
  alterado,
  salvando,
  onSalvar,
  onCancelar,
  rotuloSalvar,
  icone: Icone = Save,
  podeSalvar,
  salvoAgora,
  mensagemSalvo = 'Alterações salvas',
  situacao,
  children,
  acoesFinais,
}: {
  alterado: boolean
  salvando: boolean
  onSalvar?: () => void
  onCancelar?: () => void
  rotuloSalvar?: string
  icone?: LucideIcon
  /** Padrão: há alteração. */
  podeSalvar?: boolean
  /** Mostra a confirmação de salvo (some quando volta a mexer). */
  salvoAgora?: boolean
  mensagemSalvo?: string
  /** Texto próprio no lugar de "Alterações não salvas" / "Nenhuma alteração pendente". */
  situacao?: ReactNode
  /** Botões extras antes de "Cancelar" (ex.: Excluir tema). */
  children?: ReactNode
  /** Botões depois do de salvar (ex.: Aplicar no site). */
  acoesFinais?: ReactNode
}) {
  const pronto = salvoAgora && !alterado
  const avisar = useContext(AvisarAlteracoes)
  // Layout effect: a página fica sabendo antes do próximo clique numa aba.
  useLayoutEffect(() => {
    avisar?.(alterado)
    return () => avisar?.(false)
  }, [avisar, alterado])
  return (
    <div className="sticky bottom-0 z-20 -mx-4 mt-4 -mb-4 border-t border-border bg-surface-1/95 px-4 pt-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] backdrop-blur sm:-mx-5 sm:-mb-5 sm:px-5 lg:-mx-6.5 lg:-mb-6.5 lg:px-6.5">
      {/* No celular: a situação numa linha e os botões dividindo a largura embaixo. */}
      <div className="flex flex-wrap items-center justify-end gap-x-2.5 gap-y-2">
        <span
          aria-live="polite"
          className="flex min-w-0 basis-full items-center gap-2 text-[12px] text-muted-foreground sm:mr-auto sm:basis-auto sm:text-[12.5px]"
        >
          {pronto ? (
            <span className="flex items-center gap-1 font-semibold text-green-soft">
              <Check className="size-4" aria-hidden /> {mensagemSalvo}
            </span>
          ) : (
            <>
              <span aria-hidden className={cn('size-2.5 flex-none rounded-full', alterado ? 'bg-gold' : 'bg-green')} />
              <span className="min-w-0">{situacao ?? (alterado ? 'Alterações não salvas' : 'Nenhuma alteração pendente')}</span>
            </>
          )}
        </span>
        <div className="flex flex-1 flex-wrap justify-end gap-2 *:flex-1 sm:flex-none sm:*:flex-none">
          {children}
          {onCancelar && (
            <Button type="button" variant="outline" onClick={onCancelar} disabled={!alterado || salvando}>
              Cancelar
            </Button>
          )}
          {onSalvar && rotuloSalvar && (
            <Button type="button" onClick={onSalvar} disabled={!(podeSalvar ?? alterado) || salvando} aria-busy={salvando || undefined}>
              {salvando ? <Loader2 className="size-4 animate-spin" aria-hidden /> : <Icone className="size-4" aria-hidden />}
              {salvando ? 'Salvando…' : rotuloSalvar}
            </Button>
          )}
          {acoesFinais}
        </div>
      </div>
    </div>
  )
}

/** Estado de carregamento das abas. */
export function CarregandoConfig() {
  return <div className="rounded-xl border border-border bg-surface-2 p-5 text-sm text-muted-foreground">Carregando…</div>
}
