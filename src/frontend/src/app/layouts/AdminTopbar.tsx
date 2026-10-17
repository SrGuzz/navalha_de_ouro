import { useMemo, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { useQueryClient } from '@tanstack/react-query'
import { toast } from 'sonner'
import { Bell, PanelLeft, ChevronDown, Check, Menu, Store } from 'lucide-react'
import { formatDistanceToNow } from 'date-fns'
import { ptBR } from 'date-fns/locale'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { ROLE_INFO, getNavItems, useSessionStore } from '@/store/session-store'
import { useUIStore } from '@/store/ui-store'
import { authSnapshot, patchAdmin, useAuthStore } from '@/store/auth-store'
import { prepareSwitch } from '@/features/auth/login-rede/protocol'
import type { UnidadeDaRede } from '@/features/rede/api'
import { BuscaGlobal } from '@/features/busca/BuscaGlobal'
import { useNotificacoes } from '@/features/notificacoes/api'
import { useUnidadesDaRede } from '@/features/rede/api'
import { logoutAdmin, salvarModoDoPainel } from '@/features/auth/api'
import { mensagemErro } from '@/lib/http'
import { initials } from '@/lib/format'
import { useIsMobile } from '@/lib/use-media-query'
import type { Notificacao, Perfil } from '@/types/domain'
import { MinhaFotoDialog } from './MinhaFotoDialog'

const NIVEL_DOT: Record<Notificacao['nivel'], string> = {
  sucesso: 'bg-green',
  alerta: 'bg-gold',
  perigo: 'bg-red',
  info: 'bg-muted-2',
}

const LIDAS_KEY = 'notif-lidas'

const MODOS_DO_PAINEL = [
  { id: 'escuro', nome: 'Escuro' },
  { id: 'claro', nome: 'Claro' },
  { id: 'automatico', nome: 'Automático (segue o aparelho)' },
] as const
type ModoDoPainel = (typeof MODOS_DO_PAINEL)[number]['id']

function lerLidas(): Set<string> {
  try {
    const raw = localStorage.getItem(LIDAS_KEY)
    return new Set(raw ? (JSON.parse(raw) as string[]) : [])
  } catch {
    return new Set()
  }
}

function quandoRelativo(quando: string | null): string | null {
  if (!quando) return null
  const d = new Date(quando)
  if (Number.isNaN(d.getTime())) return null
  return formatDistanceToNow(d, { addSuffix: true, locale: ptBR })
}

export function AdminTopbar() {
  const navigate = useNavigate()
  const perfil = useSessionStore((s) => s.perfil)
  const setPerfil = useSessionStore((s) => s.setPerfil)
  const toggleSidebar = useUIStore((s) => s.toggleSidebar)
  const setMobileNavOpen = useUIStore((s) => s.setMobileNavOpen)
  const celular = useIsMobile()
  const admin = useAuthStore((s) => s.admin)
  const qc = useQueryClient()
  const role = ROLE_INFO[perfil]

  const { data: notificacoes = [] } = useNotificacoes(!!admin)
  const { data: rede, isFetching: conferindoRede, isError: erroRede } = useUnidadesDaRede(!!admin)
  // Só faz sentido trocar quando a rede tem outra unidade além desta.
  const unidades = rede && rede.unidades.length > 1 ? rede.unidades : []
  const [lidas, setLidas] = useState<Set<string>>(() => lerLidas())
  const [minhaFoto, setMinhaFoto] = useState(false)
  const naoLidas = useMemo(() => notificacoes.filter((n) => !lidas.has(n.id)).length, [notificacoes, lidas])

  function persistirLidas(next: Set<string>) {
    setLidas(next)
    try {
      localStorage.setItem(LIDAS_KEY, JSON.stringify([...next]))
    } catch {
      // localStorage indisponível (privado/limpo) — a marcação vale só nesta sessão.
    }
  }

  function abrirNotificacao(n: Notificacao) {
    persistirLidas(new Set(lidas).add(n.id))
    navigate(n.link)
  }

  function marcarTodasLidas() {
    persistirLidas(new Set([...lidas, ...notificacoes.map((n) => n.id)]))
  }
  // O seletor "Demonstrar perfil" é um showcase de demo (personas fixas). Em
  // produção/HML o perfil vem da sessão autenticada — ninguém deve trocar de
  // papel pela UI. Mesma condição do MSW (dev sem backend real).
  const demoRoleSwitcher = import.meta.env.DEV && !import.meta.env.VITE_API_URL

  function handlePickRole(p: Perfil) {
    setPerfil(p)
    const items = getNavItems(p)
    if (items[0]) navigate(items[0].path)
  }

  /** Troca na hora e grava na conta (vale em qualquer aparelho); se falhar, volta ao anterior. */
  async function trocarModo(modo: ModoDoPainel) {
    const { admin: atual, adminToken } = useAuthStore.getState()
    if (!atual || !adminToken || (atual.temaPainel ?? 'escuro') === modo) return
    const snapshot = authSnapshot('admin')
    try {
      const user = await salvarModoDoPainel(modo)
      await patchAdmin(snapshot, { temaPainel: user.temaPainel ?? modo })
    } catch (e) {
      toast.error(mensagemErro(e))
    }
  }

  async function sair() {
    await logoutAdmin()
    // Limpa o cache do React Query: as keys não são tenant-scoped, então sem
    // isto os dados desta sessão sobreviveriam para a próxima (isolamento).
    qc.clear()
    navigate('/admin/login', { replace: true })
  }

  async function trocarUnidade(unidade: UnidadeDaRede) {
    try {
      // No request occurs before navigation: native beforeunload stays intact.
      window.location.assign(unidade.acesso?.podeTrocar ? await prepareSwitch(unidade) : unidade.url)
    } catch (error) { toast.error(mensagemErro(error)) }
  }

  return (
    <header className="sticky top-0 z-40 flex h-[58px] flex-none items-center gap-2 border-b border-border bg-surface-1 px-3 sm:gap-3.5 sm:px-5">
      {/* Celular: abre a gaveta de navegação. Tablet/desktop: recolhe o menu lateral. */}
      <button
        onClick={() => (celular ? setMobileNavOpen(true) : toggleSidebar())}
        className="flex size-9 flex-none items-center justify-center rounded-lg text-muted-foreground hover:bg-highlight-soft hover:text-foreground md:size-8"
        aria-label={celular ? 'Abrir menu' : 'Alternar menu lateral'}
      >
        {celular ? <Menu className="size-5" strokeWidth={1.8} /> : <PanelLeft className="size-4" strokeWidth={1.8} />}
      </button>

      <BuscaGlobal />

      <div className="flex-1" />

      <button
        onClick={() => navigate('/')}
        aria-label="Ver como cliente"
        className="flex h-9 items-center gap-1.5 rounded-lg border border-border px-2.5 text-[12.5px] text-foreground/80 hover:border-gold hover:text-gold sm:h-auto sm:px-3 sm:py-1.5"
      >
        <Store className="size-4 sm:hidden" strokeWidth={1.8} aria-hidden />
        <span className="hidden sm:inline">Ver como cliente</span>
      </button>

      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <button
            className="relative flex size-9 items-center justify-center rounded-lg border border-border hover:border-gold"
            aria-label={naoLidas > 0 ? `Notificações (${naoLidas} não lidas)` : 'Notificações'}
          >
            <Bell className="size-4 text-foreground/75" strokeWidth={1.8} />
            {naoLidas > 0 && (
              <span className="absolute top-1.5 right-1.5 size-1.5 rounded-full border-[1.5px] border-surface-1 bg-red" />
            )}
          </button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" className="max-h-[70vh] w-[min(20rem,calc(100vw-24px))] overflow-y-auto">
          <div className="flex items-center justify-between gap-2 px-2 py-1.5">
            <DropdownMenuLabel className="p-0">Notificações</DropdownMenuLabel>
            {naoLidas > 0 && (
              <button
                onClick={(e) => {
                  e.preventDefault()
                  marcarTodasLidas()
                }}
                className="text-[11px] font-semibold text-gold hover:underline"
              >
                Marcar todas como lidas
              </button>
            )}
          </div>
          <DropdownMenuSeparator />
          {notificacoes.length === 0 ? (
            <div className="px-3 py-6 text-center text-[13px] text-muted-foreground">Nenhuma notificação no momento.</div>
          ) : (
            notificacoes.map((n) => {
              const naoLida = !lidas.has(n.id)
              const rel = quandoRelativo(n.quando)
              return (
                <DropdownMenuItem
                  key={n.id}
                  onSelect={() => abrirNotificacao(n)}
                  className="flex items-start gap-2.5 whitespace-normal py-2.5"
                >
                  <span className={`mt-1.5 size-2 flex-none rounded-full ${NIVEL_DOT[n.nivel]} ${naoLida ? '' : 'opacity-30'}`} />
                  <div className="min-w-0 flex-1">
                    <div className={`text-[13px] ${naoLida ? 'text-foreground' : 'text-muted-foreground'}`}>{n.texto}</div>
                    {rel && <div className="mt-0.5 text-[11px] text-muted-2">{rel}</div>}
                  </div>
                  {naoLida && <span className="mt-1.5 size-1.5 flex-none rounded-full bg-gold" />}
                </DropdownMenuItem>
              )
            })
          )}
        </DropdownMenuContent>
      </DropdownMenu>

      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <button
            aria-label={`${admin?.nome ?? role.nome} — ${role.label}`}
            className="flex items-center gap-2.5 rounded-lg border border-border py-1 pr-1 pl-1 hover:border-gold sm:py-1.5 sm:pr-2.5 sm:pl-1.5"
          >
            <span className="flex size-7 items-center justify-center rounded-full bg-gold text-xs font-bold text-primary-foreground">
              {initials(admin?.nome ?? role.nome)}
            </span>
            <span className="hidden text-left sm:block">
              <div className="text-[12.5px] font-semibold">{admin?.nome ?? role.nome}</div>
              <div className="text-[10.5px] text-gold-text">{role.label}</div>
            </span>
            <ChevronDown className="hidden size-2.5 text-muted-2 sm:block" strokeWidth={2.4} />
          </button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" className="w-56">
          {demoRoleSwitcher && (
            <>
              <DropdownMenuLabel className="text-[10.5px] tracking-wide text-muted-2 uppercase">
                Demonstrar perfil de acesso
              </DropdownMenuLabel>
              <DropdownMenuSeparator />
              {(Object.keys(ROLE_INFO) as Perfil[])
                .filter((p) => p !== 'cliente')
                .map((p) => {
                  const r = ROLE_INFO[p]
                  const active = p === perfil
                  return (
                    <DropdownMenuItem key={p} onSelect={() => handlePickRole(p)} className="justify-between">
                      <span>
                        <div className={`text-[13px] font-semibold ${active ? 'text-ink-gold' : ''}`}>{r.nome}</div>
                        <div className="text-[11px] text-muted-2">
                          {r.label} — {r.desc}
                        </div>
                      </span>
                      {active && <Check className="size-3.5 text-gold" />}
                    </DropdownMenuItem>
                  )
                })}
              <DropdownMenuSeparator />
            </>
          )}
          <DropdownMenuLabel className="text-[10.5px] tracking-wide text-muted-2 uppercase">Modo do painel</DropdownMenuLabel>
          <DropdownMenuRadioGroup value={admin?.temaPainel ?? 'escuro'} onValueChange={(v) => void trocarModo(v as ModoDoPainel)}>
            {MODOS_DO_PAINEL.map((m) => (
              <DropdownMenuRadioItem key={m.id} value={m.id} onSelect={(e) => e.preventDefault()} className="text-[13px]">
                {m.nome}
              </DropdownMenuRadioItem>
            ))}
          </DropdownMenuRadioGroup>
          {unidades.length > 0 && (
            <>
              <DropdownMenuSeparator />
              <DropdownMenuLabel className="text-[10.5px] tracking-wide text-muted-2 uppercase">Trocar de unidade</DropdownMenuLabel>
              {unidades.map((u) => (
                <DropdownMenuItem
                  key={u.id}
                  disabled={u.atual || conferindoRede || erroRede}
                  // Abre o endereço da outra barbearia (recarrega a página). Com
                  // alterações não salvas, o aviso do navegador continua valendo.
                  onSelect={() => trocarUnidade(u)}
                  className="justify-between text-[13px] data-[disabled]:opacity-100"
                >
                  <span className="min-w-0">
                    <div className={`truncate ${u.atual ? 'font-semibold text-ink-gold' : ''}`}>{u.nome}</div>
                    {(u.atual || u.matriz) && (
                      <div className="text-[11px] text-muted-2">
                        {[u.matriz && 'Matriz', u.atual && 'Você está aqui'].filter(Boolean).join(' · ')}
                      </div>
                    )}
                    {!u.atual && <div className="text-[11px] text-muted-2">{u.acesso?.podeTrocar ? `Acesso vinculado · ${u.acesso.perfilDestino === 'dono' ? 'Dono' : 'Gerente'}` : 'Login próprio da unidade'}</div>}
                    {!u.atual && u.acesso?.motivo && <div className="text-[11px] text-muted-2">{u.acesso.motivo}</div>}
                  </span>
                  {u.atual && <Check className="size-3.5 flex-none text-gold" />}
                </DropdownMenuItem>
              ))}
              <p className="px-2 pt-0.5 pb-1.5 text-[11px] text-muted-2">A troca contínua exige contas vinculadas pela AW Code. Sem vínculo, entre com o login próprio da unidade.</p>
            </>
          )}
          {admin?.barbeiroId && (
            <>
              <DropdownMenuSeparator />
              <DropdownMenuItem onSelect={() => setMinhaFoto(true)} className="text-[13px]">
                Minha foto
              </DropdownMenuItem>
            </>
          )}
          <DropdownMenuSeparator />
          <DropdownMenuItem onSelect={sair} className="text-red-soft focus:text-red-soft">
            Sair da conta
          </DropdownMenuItem>
          <p className="px-2 pb-1.5 text-[11px] text-muted-2">Sair encerra também os acessos abertos por esta sessão nas unidades vinculadas.</p>
        </DropdownMenuContent>
      </DropdownMenu>
      {admin?.barbeiroId && <MinhaFotoDialog barbeiroId={admin.barbeiroId} open={minhaFoto} onOpenChange={setMinhaFoto} />}
    </header>
  )
}
