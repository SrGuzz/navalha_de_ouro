import { useNavigate } from 'react-router-dom'
import { useQueryClient } from '@tanstack/react-query'
import { Bell, Search, PanelLeft, ChevronDown, Check } from 'lucide-react'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { ROLE_INFO, getNavItems, useSessionStore } from '@/store/session-store'
import { useUIStore } from '@/store/ui-store'
import { useAuthStore } from '@/store/auth-store'
import { logoutAdmin } from '@/features/auth/api'
import { initials } from '@/lib/format'
import type { Perfil } from '@/types/domain'

const NOTIFICACOES = [
  { dot: 'bg-green', txt: 'Pagamento PIX confirmado — Marcos Vidal, R$ 55 (sinal)', when: 'há 4 min' },
  { dot: 'bg-gold', txt: 'Novo agendamento online — Renan Duarte, hoje 18:30', when: 'há 22 min' },
  { dot: 'bg-red', txt: 'Assinatura inadimplente — Carlos Menezes (Plano Clube)', when: 'há 2 h' },
]

export function AdminTopbar() {
  const navigate = useNavigate()
  const perfil = useSessionStore((s) => s.perfil)
  const setPerfil = useSessionStore((s) => s.setPerfil)
  const toggleSidebar = useUIStore((s) => s.toggleSidebar)
  const admin = useAuthStore((s) => s.admin)
  const limparAdmin = useAuthStore((s) => s.clearAdmin)
  const qc = useQueryClient()
  const role = ROLE_INFO[perfil]
  // O seletor "Demonstrar perfil" é um showcase de demo (personas fixas). Em
  // produção/HML o perfil vem da sessão autenticada — ninguém deve trocar de
  // papel pela UI. Mesma condição do MSW (dev sem backend real).
  const demoRoleSwitcher = import.meta.env.DEV && !import.meta.env.VITE_API_URL

  function handlePickRole(p: Perfil) {
    setPerfil(p)
    const items = getNavItems(p)
    if (items[0]) navigate(items[0].path)
  }

  async function sair() {
    await logoutAdmin()
    limparAdmin()
    // Limpa o cache do React Query: as keys não são tenant-scoped, então sem
    // isto os dados desta sessão sobreviveriam para a próxima (isolamento).
    qc.clear()
    navigate('/admin/login', { replace: true })
  }

  return (
    <header className="sticky top-0 z-40 flex h-[58px] flex-none items-center gap-3.5 border-b border-border bg-surface-1 px-5">
      <button
        onClick={toggleSidebar}
        className="flex size-8 flex-none items-center justify-center rounded-lg text-muted-foreground hover:bg-white/5 hover:text-foreground"
        aria-label="Alternar menu lateral"
      >
        <PanelLeft className="size-4" strokeWidth={1.8} />
      </button>

      <div className="flex max-w-[380px] flex-1 items-center gap-2 rounded-lg border border-border bg-surface-3 px-3 py-2 text-muted-foreground">
        <Search className="size-3.5" strokeWidth={2} />
        <span className="text-[13px]">Buscar cliente, agendamento, comanda…</span>
      </div>

      <div className="flex-1" />

      <button
        onClick={() => navigate('/')}
        className="rounded-lg border border-border px-3 py-1.5 text-[12.5px] text-foreground/80 hover:border-gold hover:text-gold"
      >
        Ver como cliente
      </button>

      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <button
            className="relative flex size-9 items-center justify-center rounded-lg border border-border hover:border-gold"
            aria-label="Notificações"
          >
            <Bell className="size-4" strokeWidth={1.8} color="#b9b9b4" />
            <span className="absolute top-1.5 right-1.5 size-1.5 rounded-full border-[1.5px] border-surface-1 bg-red" />
          </button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" className="w-80">
          <DropdownMenuLabel>Notificações</DropdownMenuLabel>
          <DropdownMenuSeparator />
          {NOTIFICACOES.map((n, i) => (
            <DropdownMenuItem key={i} className="flex items-start gap-2.5 whitespace-normal py-2.5">
              <span className={`mt-1.5 size-2 flex-none rounded-full ${n.dot}`} />
              <div>
                <div className="text-[13px] text-foreground">{n.txt}</div>
                <div className="mt-0.5 text-[11px] text-muted-2">{n.when}</div>
              </div>
            </DropdownMenuItem>
          ))}
        </DropdownMenuContent>
      </DropdownMenu>

      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <button className="flex items-center gap-2.5 rounded-lg border border-border py-1.5 pr-2.5 pl-1.5 hover:border-gold">
            <span className="flex size-7 items-center justify-center rounded-full bg-gold text-xs font-bold text-primary-foreground">
              {initials(admin?.nome ?? role.nome)}
            </span>
            <span className="text-left">
              <div className="text-[12.5px] font-semibold">{admin?.nome ?? role.nome}</div>
              <div className="text-[10.5px] text-gold-text">{role.label}</div>
            </span>
            <ChevronDown className="size-2.5 text-muted-2" strokeWidth={2.4} />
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
          <DropdownMenuItem onSelect={sair} className="text-red-soft focus:text-red-soft">
            Sair da conta
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
    </header>
  )
}
