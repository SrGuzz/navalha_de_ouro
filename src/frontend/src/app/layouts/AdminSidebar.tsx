import { NavLink } from 'react-router-dom'
import {
  LayoutDashboard,
  CalendarDays,
  Users,
  Award,
  Scissors,
  UserCog,
  Wallet,
  Package,
  BarChart3,
  Settings,
  Receipt,
  HandCoins,
  Network,
} from 'lucide-react'
import { getNavItems } from '@/store/session-store'
import type { Perfil } from '@/types/domain'
import { cn } from '@/lib/utils'
import { useUIStore } from '@/store/ui-store'
import { useBarbearia } from '@/features/configuracoes/api'
import { useAuthStore } from '@/store/auth-store'
import { useAcessoConsolidado } from '@/features/rede/api'
import { InstallAppButton } from '@/pwa/InstallAppButton'
import { NotificacoesButton } from '@/pwa/NotificacoesButton'
import { MobileNavSheet } from './MobileNavSheet'

const ICONS: Record<string, typeof LayoutDashboard> = {
  dashboard: LayoutDashboard,
  agenda: CalendarDays,
  clientes: Users,
  assinaturas: Award,
  servicos: Scissors,
  equipe: UserCog,
  caixa: Wallet,
  estoque: Package,
  despesas: HandCoins,
  relatorios: BarChart3,
  rede: Network,
  config: Settings,
  faturas: Receipt,
}

/**
 * Conteúdo do menu do painel (marca da barbearia, navegação, instalar app,
 * endereço). Usado no menu lateral (tablet/desktop) e na gaveta do celular.
 */
function AdminNav({ perfil, collapsed, onNavigate }: { perfil: Perfil; collapsed: boolean; onNavigate?: () => void }) {
  // Faturas depende do papel AUTENTICADO (servidor), não do perfil visual.
  const donoAutenticado = useAuthStore((s) => s.admin?.perfil === 'dono')
  const navItems = getNavItems(perfil).filter((i) => i.id !== 'faturas' || donoAutenticado)
  // Consolidado da rede: só o dono da matriz com acesso liberado (o servidor decide).
  const { data: consolidado } = useAcessoConsolidado(donoAutenticado)
  if (donoAutenticado && consolidado?.pode) {
    const depois = navItems.findIndex((i) => i.id === 'relatorios')
    navItems.splice(depois + 1, 0, { id: 'rede', label: 'Rede', path: '/admin/rede' })
  }
  const { data: barbearia } = useBarbearia()

  // Nome/inicial/endereço vêm da barbearia configurada (não mais hardcoded).
  const nome = barbearia?.nome?.trim() || 'Barbearia'
  const inicial = nome.charAt(0).toUpperCase()
  const endereco = barbearia?.endereco?.trim()

  return (
    <>
      <div className="flex items-center gap-2.5 border-b border-border px-4.5 py-4">
        <div className="flex size-8.5 flex-none items-center justify-center rounded-full border-[1.2px] border-gold font-display text-base text-gold uppercase">
          {inicial}
        </div>
        {!collapsed && (
          <div className="min-w-0 pr-8 md:pr-0">
            <div className="truncate font-display text-sm tracking-wide text-ink uppercase" title={nome}>
              {nome}
            </div>
            <div className="text-[10px] tracking-wide text-muted-2">GESTÃO</div>
          </div>
        )}
      </div>

      <nav aria-label="Menu do painel" className="flex flex-1 flex-col gap-0.5 overflow-y-auto p-2.5">
        {navItems.map((item) => {
          const Icon = ICONS[item.id]
          return (
            <NavLink
              key={item.id}
              to={item.path}
              end={item.id === 'dashboard'}
              onClick={onNavigate}
              className={({ isActive }) =>
                cn(
                  'flex items-center gap-2.5 rounded-lg px-2.5 py-2.5 text-[13.5px] transition-colors hover:bg-highlight-soft',
                  isActive ? 'bg-accent font-semibold text-ink-gold' : 'text-foreground/80 font-normal',
                )
              }
              title={collapsed ? item.label : undefined}
              aria-label={collapsed ? item.label : undefined}
            >
              {({ isActive }) => (
                <>
                  <Icon className="size-4 flex-none" strokeWidth={1.7} color={isActive ? 'var(--gold)' : 'var(--muted-foreground)'} />
                  {!collapsed && <span className="truncate">{item.label}</span>}
                </>
              )}
            </NavLink>
          )
        })}
      </nav>

      <div className="border-t border-border p-2.5 empty:hidden">
        <NotificacoesButton variante="menu" publico="equipe" compacto={collapsed} />
        <InstallAppButton variante="menu" compacto={collapsed} />
      </div>

      {!collapsed && endereco && (
        <div className="truncate border-t border-border p-3.5 text-[11.5px] text-muted-2" title={endereco}>
          {endereco}
        </div>
      )}
    </>
  )
}

/** Menu lateral fixo (a partir de 768px; recolhido em ícones até 1024px). */
export function AdminSidebar({ perfil }: { perfil: Perfil }) {
  const collapsed = useUIStore((s) => s.sidebarCollapsed)

  return (
    <aside
      className={cn(
        'sticky top-0 hidden h-screen flex-none flex-col border-r border-border bg-surface-1 transition-[width] duration-200 md:flex',
        collapsed ? 'w-[68px]' : 'w-56',
      )}
    >
      <AdminNav perfil={perfil} collapsed={collapsed} />
    </aside>
  )
}

/** Gaveta com o mesmo menu, no celular. Fecha ao escolher uma tela. */
export function AdminMobileNav({ perfil }: { perfil: Perfil }) {
  const aberto = useUIStore((s) => s.mobileNavOpen)
  const setAberto = useUIStore((s) => s.setMobileNavOpen)

  return (
    <MobileNavSheet open={aberto} onOpenChange={setAberto} titulo="Menu do painel">
      <div className="flex h-full flex-col">
        <AdminNav perfil={perfil} collapsed={false} onNavigate={() => setAberto(false)} />
      </div>
    </MobileNavSheet>
  )
}
