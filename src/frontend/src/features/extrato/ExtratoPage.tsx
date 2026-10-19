import { useMemo, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { AnimatePresence, motion, useReducedMotion } from 'framer-motion'
import { ArrowDownLeft, ArrowLeft, ChevronDown, Crown, Loader2, ReceiptText, Scissors, Store } from 'lucide-react'
import { QueryError } from '@/components/shared/QueryError'
import { cn } from '@/lib/utils'
import { situacaoEstorno } from '@/lib/estorno'
import { useExtrato, type FiltroExtrato, type Lancamento, type MetodoLancamento, type StatusLancamento, type TipoLancamento } from './api'

const FILTROS: { valor: FiltroExtrato; rotulo: string }[] = [
  { valor: 'todos', rotulo: 'Tudo' },
  { valor: 'servicos', rotulo: 'Serviços' },
  { valor: 'assinatura', rotulo: 'Assinatura' },
  { valor: 'presencial', rotulo: 'Na barbearia' },
  { valor: 'estornos', rotulo: 'Estornos' },
]

const ICONE: Record<TipoLancamento, typeof Scissors> = {
  servico: Scissors,
  assinatura: Crown,
  presencial: Store,
  estorno: ArrowDownLeft,
}

const TIPO_ROTULO: Record<TipoLancamento, string> = {
  servico: 'Serviço pelo app',
  assinatura: 'Assinatura',
  presencial: 'Pago na barbearia',
  estorno: 'Estorno',
}

const METODO: Record<Exclude<MetodoLancamento, null>, string> = {
  pix: 'PIX',
  cartao: 'Cartão',
  boleto: 'Boleto',
  dinheiro: 'Dinheiro',
  credito: 'Crédito da casa',
  misto: 'Mais de uma forma',
}

const STATUS: Record<StatusLancamento, { rotulo: string; classe: string }> = {
  pago: { rotulo: 'Pago', classe: 'bg-green/10 text-green' },
  pendente: { rotulo: 'Pendente', classe: 'bg-gold/10 text-gold' },
  vencido: { rotulo: 'Vencido', classe: 'bg-red/10 text-red-soft' },
  recusado: { rotulo: 'Recusado', classe: 'bg-red/10 text-red-soft' },
  expirado: { rotulo: 'Expirado', classe: 'bg-highlight-soft text-muted-foreground' },
  cancelado: { rotulo: 'Cancelado', classe: 'bg-highlight-soft text-muted-foreground' },
  estornado: { rotulo: 'Estornado', classe: 'bg-sky-500/10 text-sky-300' },
}

const brl = (v: string | number) => Number(v).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' })

function data(iso: string | null, opcoes: Intl.DateTimeFormatOptions): string {
  if (!iso) return ''
  const d = /^\d{4}-\d{2}-\d{2}$/.test(iso) ? new Date(`${iso}T12:00:00`) : new Date(iso)
  return Number.isNaN(d.getTime()) ? '' : d.toLocaleDateString('pt-BR', opcoes)
}

function chaveMes(iso: string | null): string {
  if (!iso) return 'sem-data'
  const d = new Date(iso)
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`
}

function rotuloMes(chave: string): string {
  if (chave === 'sem-data') return 'Sem data'
  const [ano, mes] = chave.split('-').map(Number)
  const texto = new Date(ano, mes - 1, 1).toLocaleDateString('pt-BR', { month: 'long', year: 'numeric' })
  return texto.charAt(0).toUpperCase() + texto.slice(1)
}

/** Valor como no extrato: saída paga com "−", estorno com "+", não pago esmaecido. */
function Valor({ l }: { l: Lancamento }) {
  const entrada = l.sentido === 'entrada' && !!situacaoEstorno(l, l.status)?.confirmado
  const efetivo = l.sentido === 'saida' && (l.status === 'pago' || l.status === 'estornado')
  return (
    <span
      className={cn(
        'shrink-0 text-right text-[14px] font-semibold tabular-nums',
        entrada ? 'text-green' : efetivo ? 'text-ink' : 'text-muted-2',
        (l.status === 'expirado' || l.status === 'cancelado') && 'line-through decoration-muted-2/60',
      )}
    >
      {entrada ? '+ ' : efetivo ? '− ' : ''}
      {brl(l.valor)}
    </span>
  )
}

function Linha({ l, aberto, onAlternar }: { l: Lancamento; aberto: boolean; onAlternar: () => void }) {
  const reduzir = useReducedMotion()
  const Icone = ICONE[l.tipo]
  const estorno = situacaoEstorno(l, l.status)
  const entradaConfirmada = l.sentido === 'entrada' && !!estorno?.confirmado
  const status = estorno && (l.sentido === 'entrada' || l.status === 'estornado') ? estorno : STATUS[l.status]
  const metodo = l.metodo ? METODO[l.metodo] : null
  const idDetalhe = `lanc-${l.id}`

  return (
    <li className="border-b border-border/60 last:border-none">
      <button
        type="button"
        onClick={onAlternar}
        aria-expanded={aberto}
        aria-controls={idDetalhe}
        className="flex w-full items-center gap-3 px-1 py-3 text-left transition-colors hover:bg-highlight-soft focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none"
      >
        <span
          className={cn(
            'flex size-9 flex-none items-center justify-center rounded-full border',
            entradaConfirmada ? 'border-green/40 bg-green/10 text-green' : 'border-border bg-surface-3 text-gold',
          )}
          aria-hidden
        >
          <Icone className="size-4" strokeWidth={1.8} />
        </span>
        <span className="min-w-0 flex-1">
          <span className="block truncate text-[13.5px] font-semibold text-ink">{l.titulo}</span>
          <span className="mt-0.5 flex flex-wrap items-center gap-x-1.5 gap-y-0.5 text-[11.5px] text-muted-foreground">
            <span>{data(l.data, { day: '2-digit', month: 'short' })}</span>
            {metodo && <span>· {metodo}</span>}
            {(estorno || l.status !== 'pago') && <span className={cn('rounded-full px-1.5 py-px text-[10.5px] font-semibold', (estorno ?? status).classe)}>{(estorno ?? status).rotulo}</span>}
          </span>
        </span>
        <Valor l={l} />
        <ChevronDown className={cn('size-4 flex-none text-muted-2 transition-transform', aberto && 'rotate-180')} aria-hidden />
      </button>

      <AnimatePresence initial={false}>
        {aberto && (
          <motion.div
            id={idDetalhe}
            initial={reduzir ? false : { height: 0, opacity: 0 }}
            animate={{ height: 'auto', opacity: 1 }}
            exit={reduzir ? { opacity: 0 } : { height: 0, opacity: 0 }}
            transition={{ duration: 0.2 }}
            className="overflow-hidden"
          >
            <dl className="mb-3 rounded-xl border border-border bg-surface-2 p-3 text-[12.5px]">
              <div className="flex justify-between gap-3 py-1">
                <dt className="text-muted-foreground">Tipo</dt>
                <dd className="text-right text-ink">{TIPO_ROTULO[l.tipo]}</dd>
              </div>
              {l.detalhe && (
                <div className="flex justify-between gap-3 py-1">
                  <dt className="text-muted-foreground">Descrição</dt>
                  <dd className="text-right text-ink">{l.detalhe}</dd>
                </div>
              )}
              <div className="flex justify-between gap-3 py-1">
                <dt className="text-muted-foreground">Situação</dt>
                <dd><span className={cn('rounded-full px-2 py-0.5 text-[11px] font-semibold', status.classe)}>{status.rotulo}</span></dd>
              </div>
              <div className="flex justify-between gap-3 py-1">
                <dt className="text-muted-foreground">{entradaConfirmada ? 'Devolvido em' : l.status === 'pago' ? 'Pago em' : 'Data'}</dt>
                <dd className="text-right text-ink">{data(l.data, { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' }) || '—'}</dd>
              </div>
              {estorno && (
                <>
                  <div className="flex justify-between gap-3 py-1"><dt className="text-muted-foreground">Estorno</dt><dd className="text-right">{estorno.rotulo}</dd></div>
                  <p className="py-1 text-muted-foreground">{estorno.descricao}</p>
                  {l.refundAmount != null && <div className="flex justify-between gap-3 py-1"><dt className="text-muted-foreground">Valor solicitado do estorno</dt><dd>{brl(l.refundAmount)}</dd></div>}
                  {Number(l.refundConfirmedAmount) > 0 && <div className="flex justify-between gap-3 py-1"><dt className="text-muted-foreground">Valor confirmado do estorno</dt><dd>{brl(l.refundConfirmedAmount!)}</dd></div>}
                  {l.refundRequestedAt && <div className="flex justify-between gap-3 py-1"><dt className="text-muted-foreground">Solicitado em</dt><dd>{data(l.refundRequestedAt, {day: '2-digit', month: '2-digit', year: 'numeric'})}</dd></div>}
                  {l.refundAcceptedAt && <div className="flex justify-between gap-3 py-1"><dt className="text-muted-foreground">Aceito pelo provedor em</dt><dd>{data(l.refundAcceptedAt, {day: '2-digit', month: '2-digit', year: 'numeric'})}</dd></div>}
                  {l.refundCompletedAt && estorno.confirmado && <div className="flex justify-between gap-3 py-1"><dt className="text-muted-foreground">Confirmado em</dt><dd>{data(l.refundCompletedAt, {day: '2-digit', month: '2-digit', year: 'numeric'})}</dd></div>}
                </>
              )}
              {l.vencimento && (
                <div className="flex justify-between gap-3 py-1">
                  <dt className="text-muted-foreground">{l.tipo === 'servico' ? 'Válido até' : 'Vencimento'}</dt>
                  <dd className="text-right text-ink">{data(l.vencimento, { day: '2-digit', month: '2-digit', year: 'numeric' })}</dd>
                </div>
              )}
              {l.partes.length > 1 ? (
                l.partes.map((p, i) => (
                  <div key={i} className="flex justify-between gap-3 py-1">
                    <dt className="text-muted-foreground">{p.metodo ? METODO[p.metodo] : 'Outro'}</dt>
                    <dd className="text-right text-ink tabular-nums">{brl(p.valor)}</dd>
                  </div>
                ))
              ) : metodo ? (
                <div className="flex justify-between gap-3 py-1">
                  <dt className="text-muted-foreground">Forma</dt>
                  <dd className="text-right text-ink">{metodo}</dd>
                </div>
              ) : null}
              {l.status === 'vencido' && l.tipo === 'assinatura' && (
                <p className="mt-1.5 text-[11.5px] text-gold">Esta mensalidade continua em aberto. Atualize o cartão em Assinaturas e cartões.</p>
              )}
            </dl>
          </motion.div>
        )}
      </AnimatePresence>
    </li>
  )
}

/**
 * Extrato do cliente na barbearia: tudo o que já foi cobrado (serviços pelo app,
 * mensalidades da assinatura, atendimentos pagos no balcão) e os estornos, mês a
 * mês, como um extrato bancário. Só leitura.
 */
export function ExtratoPage() {
  const navigate = useNavigate()

  return (
    <div className="min-h-screen px-5 pt-14 pb-24 md:pt-8">
      <div className="mb-5 flex items-center gap-3">
        <button
          onClick={() => navigate('/conta')}
          aria-label="Voltar para a conta"
          className="flex size-9 items-center justify-center rounded-xl border border-border text-foreground/80 hover:border-gold hover:text-gold"
        >
          <ArrowLeft size={17} />
        </button>
        <div>
          <h1 className="text-base font-bold text-ink">Extrato</h1>
          <p className="text-[11.5px] text-muted-foreground">Tudo o que você já pagou na barbearia</p>
        </div>
      </div>
      <ExtratoCliente />
    </div>
  )
}

/**
 * Resumo + filtros + lançamentos mês a mês. Na área do cliente (sem
 * `clienteId`) mostra o próprio extrato; no painel, o do cliente informado.
 */
export function ExtratoCliente({ clienteId, painel = false }: { clienteId?: string; painel?: boolean }) {
  const reduzir = useReducedMotion()
  const [filtro, setFiltro] = useState<FiltroExtrato>('todos')
  const [aberto, setAberto] = useState<string | null>(null)
  const { data, isLoading, error, refetch, fetchNextPage, hasNextPage, isFetchingNextPage, isPlaceholderData } = useExtrato(filtro, clienteId)

  const resumo = data?.pages[0]?.resumo
  const lancamentos = useMemo(() => data?.pages.flatMap((p) => p.data) ?? [], [data])
  const temVerificacao = lancamentos.some((l) => situacaoEstorno(l, l.status)?.emVerificacao)
  const meses = useMemo(() => {
    const grupos: { chave: string; itens: Lancamento[] }[] = []
    for (const l of lancamentos) {
      const chave = chaveMes(l.data)
      const ultimo = grupos[grupos.length - 1]
      if (ultimo?.chave === chave) ultimo.itens.push(l)
      else grupos.push({ chave, itens: [l] })
    }
    return grupos
  }, [lancamentos])

  return (
    <div>
      {resumo ? (
        <motion.section
          initial={reduzir ? false : { opacity: 0, y: 8 }}
          animate={{ opacity: 1, y: 0 }}
          aria-label="Resumo dos últimos 12 meses"
          className="mb-4 rounded-2xl border border-gold/30 bg-gradient-to-br from-gold/15 to-gold/[0.02] p-4"
        >
          <div className="text-[11.5px] tracking-wide text-muted-foreground uppercase">Total gasto nos últimos 12 meses</div>
          <div className="mt-1 font-display text-3xl text-ink tabular-nums">{brl(resumo.liquido)}</div>
          <div className="mt-3 grid grid-cols-3 gap-2 text-[11.5px]">
            <div className="rounded-xl bg-[var(--scrim-soft)] px-2.5 py-2">
              <div className="text-muted-foreground">Pago</div>
              <div className="font-semibold text-ink tabular-nums">{brl(resumo.pago)}</div>
            </div>
            <div className="rounded-xl bg-[var(--scrim-soft)] px-2.5 py-2">
              <div className="text-muted-foreground">{temVerificacao ? 'Estornos registrados' : 'Estornos'}</div>
              <div className={cn('font-semibold tabular-nums', temVerificacao ? 'text-ink' : 'text-green')}>{brl(resumo.estornado)}</div>
            </div>
            <div className="rounded-xl bg-[var(--scrim-soft)] px-2.5 py-2">
              <div className="text-muted-foreground">Em aberto</div>
              <div className={cn('font-semibold tabular-nums', resumo.emAberto.quantidade ? 'text-gold' : 'text-ink')}>
                {resumo.emAberto.quantidade ? brl(resumo.emAberto.valor) : '—'}
              </div>
            </div>
          </div>
        </motion.section>
      ) : isLoading ? (
        <div className="mb-4 h-[132px] animate-pulse rounded-2xl border border-border bg-surface-2" aria-hidden />
      ) : null}

      {temVerificacao && (
        <p role="status" className="mb-4 rounded-xl border border-gold/30 p-3 text-xs text-gold">
          Há valores históricos de estorno em verificação. O histórico não comprova a devolução; aguarde a confirmação do provedor.
        </p>
      )}

      <div
        role="tablist"
        aria-label="Filtrar lançamentos"
        className={cn('mb-3 flex gap-2 overflow-x-auto pb-1 [scrollbar-width:none]', !painel && '-mx-5 px-5')}
      >
        {FILTROS.map((f) => (
          <button
            key={f.valor}
            role="tab"
            aria-selected={filtro === f.valor}
            onClick={() => {
              setFiltro(f.valor)
              setAberto(null)
            }}
            className={cn(
              'shrink-0 rounded-full border px-3.5 py-1.5 text-[12.5px] transition-colors',
              filtro === f.valor ? 'border-gold bg-gold/10 font-semibold text-ink' : 'border-border text-muted-foreground hover:text-foreground',
            )}
          >
            {f.rotulo}
          </button>
        ))}
      </div>

      {isLoading && (
        <div role="status" className="flex flex-col gap-2.5 py-2" aria-label="Carregando extrato">
          {[0, 1, 2, 3].map((i) => (
            <div key={i} className="flex items-center gap-3">
              <div className="size-9 animate-pulse rounded-full bg-surface-3" />
              <div className="h-9 flex-1 animate-pulse rounded-lg bg-surface-2" />
            </div>
          ))}
        </div>
      )}

      {error && !data && <QueryError error={error} onRetry={() => void refetch()} />}

      {data && lancamentos.length === 0 && (
        <div className="rounded-2xl border border-dashed border-border bg-surface-2 px-5 py-12 text-center">
          <ReceiptText className="mx-auto mb-3 size-7 text-muted-2" strokeWidth={1.5} />
          <div className="text-[14px] font-semibold text-ink">
            {filtro === 'todos' ? 'Nenhum pagamento por aqui ainda' : 'Nada neste filtro'}
          </div>
          <p className="mt-1 text-[12.5px] text-muted-foreground">
            {filtro !== 'todos'
              ? 'Tente outro filtro para ver os demais lançamentos.'
              : painel
                ? 'Serviços pagos pelo app, mensalidades da assinatura e pagamentos no balcão deste cliente aparecem aqui.'
                : 'Quando você pagar um serviço ou a assinatura, ele aparece neste extrato.'}
          </p>
        </div>
      )}

      <div className={cn('transition-opacity', isPlaceholderData && 'opacity-60')}>
        {meses.map((m) => (
          <section key={m.chave} aria-labelledby={`mes-${m.chave}`} className="mb-2">
            <h2
              id={`mes-${m.chave}`}
              className={cn(
                '-mx-1 px-1 py-2 text-[11.5px] font-semibold tracking-wide text-muted-2 uppercase',
                // Na área do cliente o mês acompanha a rolagem; no painel o cartão rola junto da página.
                !painel && 'sticky top-0 z-10 bg-site-surface/95 backdrop-blur md:bg-background/95',
              )}
            >
              {rotuloMes(m.chave)}
            </h2>
            <ul>
              {m.itens.map((l) => (
                <Linha key={l.id} l={l} aberto={aberto === l.id} onAlternar={() => setAberto((a) => (a === l.id ? null : l.id))} />
              ))}
            </ul>
          </section>
        ))}
      </div>

      {hasNextPage && (
        <button
          type="button"
          onClick={() => void fetchNextPage()}
          disabled={isFetchingNextPage}
          aria-busy={isFetchingNextPage || undefined}
          className="mt-3 flex w-full items-center justify-center gap-2 rounded-xl border border-border py-2.5 text-[13px] text-foreground/90 hover:border-gold/60 disabled:opacity-60"
        >
          {isFetchingNextPage && <Loader2 className="size-4 animate-spin" />}
          {isFetchingNextPage ? 'Carregando…' : 'Carregar lançamentos anteriores'}
        </button>
      )}

      {data && lancamentos.length > 0 && (
        <p className="mt-4 text-center text-[11px] text-muted-2">
          Cobranças não pagas aparecem para referência e não entram nos totais.
        </p>
      )}
    </div>
  )
}
