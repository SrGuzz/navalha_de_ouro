import { NavLink } from 'react-router-dom'
import { CalendarDays, Crown, Home, User } from 'lucide-react'
import { cn } from '@/lib/utils'
import { useAuthStore } from '@/store/auth-store'

/** Rotas com barra inferior (as demais são fluxos: wizard, PIX, checkout). */
export const CLIENT_TAB_PATHS = ['/', '/agendamentos', '/planos', '/servicos', '/conta']

const TABS = [
  { to: '/', label: 'Início', Icon: Home, exact: true },
  { to: '/agendamentos', label: 'Agendamentos', Icon: CalendarDays, exact: false },
  { to: '/planos', label: 'Planos', Icon: Crown, exact: false },
  { to: '/conta', label: 'Perfil', Icon: User, exact: false },
]

/**
 * Menu inferior da área do cliente (Início · Agendamentos · Planos · Perfil). Só aparece
 * para cliente logado; a decisão de exibir por rota fica no ClientLayout.
 */
export function ClientTabBar() {
  const cliente = useAuthStore((s) => s.cliente)
  if (!cliente) return null

  return (
    <nav className="fixed bottom-0 left-1/2 z-50 w-full max-w-[430px] -translate-x-1/2 border-t border-site-line bg-site-surface/95 backdrop-blur md:hidden">
      <div className="flex">
        {TABS.map(({ to, label, Icon, exact }) => (
          <NavLink
            key={to}
            to={to}
            end={exact}
            className={({ isActive }) =>
              cn(
                'flex flex-1 flex-col items-center gap-1 py-2.5 text-[10.5px] font-medium transition-colors',
                isActive ? 'text-gold' : 'text-muted-foreground hover:text-foreground',
              )
            }
          >
            <Icon className="size-5" strokeWidth={1.8} />
            {label}
          </NavLink>
        ))}
      </div>
    </nav>
  )
}
