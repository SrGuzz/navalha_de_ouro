import { useEffect, useId, useMemo, useRef, useState, type ReactNode } from 'react'
import { useNavigate } from 'react-router-dom'
import { addDays, format, parseISO } from 'date-fns'
import { ptBR } from 'date-fns/locale'
import { ArrowRight, CalendarDays, Loader2, Receipt, Search, User } from 'lucide-react'
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@/components/ui/dialog'
import { StatusPill } from '@/components/shared/StatusPill'
import { formatarMinutos } from '@/lib/expediente'
import { initials } from '@/lib/format'
import { cn } from '@/lib/utils'
import { getNavItems, useSessionStore } from '@/store/session-store'
import { BUSCA_MINIMO, useBusca, type AgendamentoEncontrado, type ComandaEncontrada } from './api'

type Grupo = 'Páginas' | 'Clientes' | 'Agendamentos' | 'Comandas'

interface Item {
  chave: string
  grupo: Grupo
  titulo: string
  detalhe?: string | null
  /** Ícone ou avatar à esquerda. */
  marca: ReactNode
  /** Selo à direita (status, bloqueado…). */
  selo?: ReactNode
  link: string
}

/** Minúsculas e sem acento, para "horario" achar "Horários". */
const normalizar = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase()

const ehMac = () => typeof navigator !== 'undefined' && /Mac|iPhone|iPad/.test(navigator.platform || navigator.userAgent)

function quando(a: AgendamentoEncontrado): string {
  const hoje = format(new Date(), 'yyyy-MM-dd')
  const amanha = format(addDays(new Date(), 1), 'yyyy-MM-dd')
  const dia =
    a.data === hoje
      ? 'Hoje'
      : a.data === amanha
        ? 'Amanhã'
        : format(parseISO(a.data), 'EEE, dd/MM', { locale: ptBR }).replace(/^\w/, (c) => c.toUpperCase())
  return `${dia} · ${formatarMinutos(a.inicioMin)}`
}

function linkDaComanda(c: ComandaEncontrada): string {
  if (c.status === 'aberta') return `/admin/caixa?comanda=${encodeURIComponent(c.id)}`
  // Fechada: o histórico fica no extrato da ficha do cliente.
  return c.clienteId ? `/admin/clientes/${encodeURIComponent(c.clienteId)}` : '/admin/caixa'
}

const ICONE_PAGINA = (
  <span aria-hidden className="flex size-8 flex-none items-center justify-center rounded-lg bg-surface-3 text-muted-foreground">
    <ArrowRight className="size-4" strokeWidth={1.8} />
  </span>
)

function Marca({ children }: { children: ReactNode }) {
  return (
    <span aria-hidden className="flex size-8 flex-none items-center justify-center rounded-lg bg-gold/10 text-gold">
      {children}
    </span>
  )
}

/**
 * Busca do topo do painel. Abre com clique, Ctrl+K (⌘K no Mac) ou "/":
 * mostra as páginas do perfil e, a partir de 2 letras, clientes, agendamentos
 * e comandas vindos do servidor (que filtra o que cada perfil pode ver).
 * Setas para navegar, Enter para abrir e Esc para fechar.
 */
export function BuscaGlobal() {
  const navigate = useNavigate()
  const perfil = useSessionStore((s) => s.perfil)
  const [aberto, setAberto] = useState(false)
  const [texto, setTexto] = useState('')
  const [termo, setTermo] = useState('')
  const [ativo, setAtivo] = useState(0)
  const lista = useRef<HTMLDivElement>(null)
  const idLista = useId()
  const atalho = ehMac() ? '⌘K' : 'Ctrl K'

  // Espera parar de digitar antes de ir ao servidor.
  useEffect(() => {
    const t = window.setTimeout(() => setTermo(texto.trim()), 250)
    return () => window.clearTimeout(t)
  }, [texto])

  // Ctrl+K / ⌘K de qualquer lugar; "/" quando não se está digitando em outro campo.
  useEffect(() => {
    function aoTeclar(e: KeyboardEvent) {
      const alvo = e.target as HTMLElement | null
      const digitando = !!alvo && (alvo.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT'].includes(alvo.tagName))
      if ((e.key === 'k' || e.key === 'K') && (e.metaKey || e.ctrlKey)) {
        e.preventDefault()
        setAberto(true)
      } else if (e.key === '/' && !digitando && !e.metaKey && !e.ctrlKey && !e.altKey) {
        e.preventDefault()
        setAberto(true)
      }
    }
    window.addEventListener('keydown', aoTeclar)
    return () => window.removeEventListener('keydown', aoTeclar)
  }, [])

  const buscando = termo.length >= BUSCA_MINIMO
  const { data, isFetching, isError } = useBusca(termo, aberto)
  const resultado = buscando ? data : undefined

  const itens = useMemo<Item[]>(() => {
    const q = normalizar(texto.trim())
    const paginas = getNavItems(perfil)
      .filter((p) => !q || normalizar(p.label).includes(q))
      .map<Item>((p) => ({ chave: `pagina-${p.id}`, grupo: 'Páginas', titulo: p.label, marca: ICONE_PAGINA, link: p.path }))
    if (!buscando || !resultado) return paginas

    return [
      ...paginas,
      ...resultado.clientes.map<Item>((c) => ({
        chave: `cliente-${c.id}`,
        grupo: 'Clientes',
        titulo: c.nome,
        detalhe: [c.telefone, c.email].filter(Boolean).join(' · ') || null,
        marca: (
          <span
            aria-hidden
            className="flex size-8 flex-none items-center justify-center rounded-full border border-gold/25 bg-gold/10 text-[11px] font-bold text-gold"
          >
            {initials(c.nome)}
          </span>
        ),
        selo: c.bloqueado ? (
          <span className="rounded-full bg-red/12 px-2 py-0.5 text-[10.5px] font-semibold text-red-soft">Bloqueado</span>
        ) : null,
        link: `/admin/clientes/${encodeURIComponent(c.id)}`,
      })),
      ...resultado.agendamentos.map<Item>((a) => ({
        chave: `agendamento-${a.id}`,
        grupo: 'Agendamentos',
        titulo: `${a.clienteNome || 'Cliente'} — ${a.servicoNome || 'Atendimento'}`,
        detalhe: [quando(a), a.barbeiroNome].filter(Boolean).join(' · '),
        marca: (
          <Marca>
            <CalendarDays className="size-4" strokeWidth={1.8} />
          </Marca>
        ),
        selo: <StatusPill status={a.status} />,
        link: `/admin/agenda?data=${a.data}&agendamento=${encodeURIComponent(a.id)}`,
      })),
      ...resultado.comandas.map<Item>((c) => ({
        chave: `comanda-${c.id}`,
        grupo: 'Comandas',
        titulo: `Comanda ${c.numero.startsWith('#') ? c.numero : `#${c.numero}`} — ${c.clienteNome || 'Cliente'}`,
        detalhe: c.barbeiroNome,
        marca: (
          <Marca>
            <Receipt className="size-4" strokeWidth={1.8} />
          </Marca>
        ),
        selo: (
          <span
            className={cn(
              'rounded-full px-2 py-0.5 text-[10.5px] font-semibold',
              c.status === 'aberta' ? 'bg-green/12 text-green-soft' : 'bg-highlight-soft text-muted-2',
            )}
          >
            {c.status === 'aberta' ? 'Aberta' : 'Fechada'}
          </span>
        ),
        link: linkDaComanda(c),
      })),
    ]
  }, [texto, perfil, buscando, resultado])

  // Nova lista: volta ao primeiro item.
  useEffect(() => setAtivo(0), [texto, resultado])

  // Mantém o item ativo à vista ao andar com as setas.
  useEffect(() => {
    lista.current?.querySelector(`[data-indice="${ativo}"]`)?.scrollIntoView?.({ block: 'nearest' })
  }, [ativo])

  function mudarAberto(v: boolean) {
    setAberto(v)
    if (!v) {
      setTexto('')
      setTermo('')
    }
  }

  function abrir(item: Item) {
    mudarAberto(false)
    navigate(item.link)
  }

  function aoTeclarNaBusca(e: React.KeyboardEvent<HTMLInputElement>) {
    if (itens.length === 0) return
    if (e.key === 'ArrowDown') {
      e.preventDefault()
      setAtivo((i) => (i + 1) % itens.length)
    } else if (e.key === 'ArrowUp') {
      e.preventDefault()
      setAtivo((i) => (i - 1 + itens.length) % itens.length)
    } else if (e.key === 'Enter') {
      e.preventDefault()
      const item = itens[ativo]
      if (item) abrir(item)
    }
  }

  const grupos = (['Páginas', 'Clientes', 'Agendamentos', 'Comandas'] as Grupo[])
    .map((g) => ({ grupo: g, itens: itens.map((item, indice) => ({ item, indice })).filter(({ item }) => item.grupo === g) }))
    .filter((g) => g.itens.length > 0)
  const semResultado = buscando && !!resultado && !isFetching && grupos.every((g) => g.grupo === 'Páginas')
  const idAtivo = itens[ativo] ? `${idLista}-${ativo}` : undefined

  return (
    <>
      {/* Desktop: a barra com o texto de ajuda. Celular: só o ícone. */}
      <button
        type="button"
        onClick={() => setAberto(true)}
        aria-label="Buscar cliente, agendamento ou comanda"
        aria-keyshortcuts="Control+K Meta+K"
        className="hidden max-w-[380px] flex-1 items-center gap-2 rounded-lg border border-border bg-surface-3 px-3 py-2 text-left text-muted-foreground transition-colors hover:border-gold/50 hover:text-foreground md:flex"
      >
        <Search className="size-3.5 flex-none" strokeWidth={2} aria-hidden />
        <span className="flex-1 truncate text-[13px]">Buscar cliente, agendamento, comanda…</span>
        <kbd className="hidden flex-none rounded border border-border bg-surface-1 px-1.5 py-0.5 font-sans text-[10.5px] text-muted-2 lg:inline">
          {atalho}
        </kbd>
      </button>
      <button
        type="button"
        onClick={() => setAberto(true)}
        aria-label="Buscar"
        className="flex size-9 flex-none items-center justify-center rounded-lg text-muted-foreground hover:bg-highlight-soft hover:text-foreground md:hidden"
      >
        <Search className="size-4.5" strokeWidth={1.8} aria-hidden />
      </button>

      <Dialog open={aberto} onOpenChange={mudarAberto}>
        <DialogContent
          showCloseButton={false}
          className="top-[4dvh] max-w-[calc(100%-1rem)] translate-y-0 gap-0 overflow-hidden p-0 sm:top-[12dvh] sm:max-w-xl"
        >
          <DialogTitle className="sr-only">Buscar no painel</DialogTitle>
          <DialogDescription className="sr-only">
            Digite o nome do cliente, o telefone, o serviço ou o número da comanda. Use as setas para escolher e Enter para abrir.
          </DialogDescription>
          <div className="flex items-center gap-2.5 border-b border-border px-4">
            {isFetching ? (
              <Loader2 className="size-4 flex-none animate-spin text-gold" aria-hidden />
            ) : (
              <Search className="size-4 flex-none text-muted-2" aria-hidden />
            )}
            <input
              autoFocus
              value={texto}
              onChange={(e) => setTexto(e.target.value)}
              onKeyDown={aoTeclarNaBusca}
              placeholder="Cliente, telefone, serviço ou nº da comanda"
              role="combobox"
              aria-label="Buscar no painel"
              aria-expanded
              aria-controls={idLista}
              aria-activedescendant={idAtivo}
              aria-autocomplete="list"
              maxLength={80}
              className="h-13 min-w-0 flex-1 bg-transparent text-[14.5px] text-foreground outline-none placeholder:text-muted-2"
            />
            <kbd className="hidden flex-none rounded border border-border px-1.5 py-0.5 font-sans text-[10.5px] text-muted-2 sm:inline">
              Esc
            </kbd>
          </div>

          <div ref={lista} id={idLista} role="listbox" aria-label="Resultados" className="max-h-[min(62dvh,30rem)] overflow-y-auto p-2">
            {grupos.map(({ grupo, itens: doGrupo }) => (
              <div key={grupo} role="group" aria-label={grupo} className="mb-1.5 last:mb-0">
                <div className="px-2.5 pt-1.5 pb-1 text-[10.5px] font-semibold tracking-wide text-muted-2 uppercase">{grupo}</div>
                {doGrupo.map(({ item, indice }) => (
                  <div
                    key={item.chave}
                    id={`${idLista}-${indice}`}
                    data-indice={indice}
                    role="option"
                    aria-selected={indice === ativo}
                    onMouseMove={() => indice !== ativo && setAtivo(indice)}
                    onClick={() => abrir(item)}
                    className={cn(
                      'flex cursor-pointer items-center gap-3 rounded-lg px-2.5 py-2 transition-colors',
                      indice === ativo ? 'bg-highlight-soft' : 'hover:bg-highlight-soft/60',
                    )}
                  >
                    {item.marca}
                    <div className="min-w-0 flex-1">
                      <div className="truncate text-[13px] font-semibold text-ink">{item.titulo}</div>
                      {item.detalhe && <div className="truncate text-[11.5px] text-muted-foreground">{item.detalhe}</div>}
                    </div>
                    {item.selo && <div className="flex-none">{item.selo}</div>}
                  </div>
                ))}
              </div>
            ))}

            {!buscando && (
              <p className="flex items-center gap-2 px-2.5 py-3 text-[12px] text-muted-foreground">
                <User className="size-3.5 flex-none" aria-hidden />
                Digite ao menos {BUSCA_MINIMO} letras para buscar clientes, agendamentos e comandas.
              </p>
            )}
            {buscando && !resultado && !isError && <p className="px-2.5 py-3 text-[12.5px] text-muted-foreground">Buscando…</p>}
            {isError && (
              <p className="px-2.5 py-3 text-[12.5px] text-red-soft">Não foi possível buscar agora. Tente de novo em instantes.</p>
            )}
            {semResultado && !isError && (
              <p className="px-2.5 py-3 text-[12.5px] text-muted-foreground">
                Nenhum cliente, agendamento ou comanda encontrado para “{termo}”.
              </p>
            )}
          </div>

          <div className="hidden items-center gap-3 border-t border-border px-4 py-2 text-[11px] text-muted-2 sm:flex">
            <span>
              <kbd className="font-sans">↑</kbd> <kbd className="font-sans">↓</kbd> navegar
            </span>
            <span>
              <kbd className="font-sans">Enter</kbd> abrir
            </span>
            <span>
              <kbd className="font-sans">Esc</kbd> fechar
            </span>
          </div>
        </DialogContent>
      </Dialog>
    </>
  )
}
