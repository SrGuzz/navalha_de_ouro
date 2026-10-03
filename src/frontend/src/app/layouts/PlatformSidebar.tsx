import { NavLink, useNavigate } from 'react-router-dom'
import { useQueryClient } from '@tanstack/react-query'
import {
  LayoutDashboard,
  Building2,
  Package,
  CreditCard,
  ReceiptText,
  Wallet,
  MessageCircle,
  ShieldCheck,
  ScrollText,
  LogOut,
} from 'lucide-react'
import { cn } from '@/lib/utils'
import { useAuthStore } from '@/store/auth-store'
import { InstallAppButton } from '@/pwa/InstallAppButton'

const ITEMS = [
  { to: '/platform', label: 'Dashboard', icon: LayoutDashboard, end: true },
  { to: '/platform/tenants', label: 'Tenants', icon: Building2 },
  { to: '/platform/planos', label: 'Planos', icon: Package },
  { to: '/platform/assinaturas', label: 'Assinaturas', icon: CreditCard },
  { to: '/platform/faturas', label: 'Faturas SaaS', icon: ReceiptText },
  { to: '/platform/pagamentos', label: 'Pagamentos', icon: Wallet },
  { to: '/platform/whatsapp', label: 'WhatsApp', icon: MessageCircle },
  { to: '/platform/admins', label: 'Platform Admins', icon: ShieldCheck },
  { to: '/platform/auditoria', label: 'Auditoria', icon: ScrollText },
]

export function PlatformSidebar() {
  const navigate = useNavigate()
  const platform = useAuthStore((s) => s.platform)
  const clearPlatform = useAuthStore((s) => s.clearPlatform)
  const qc = useQueryClient()

  function sair() {
    clearPlatform()
    // Limpa o cache do React Query (keys não são tenant-scoped) — isolamento.
    qc.clear()
    navigate('/platform/login', { replace: true })
  }

  return (
    <aside className="sticky top-0 flex h-screen w-60 flex-none flex-col border-r border-border bg-surface-1">
      <div className="flex items-center gap-2.5 border-b border-border px-4.5 py-4">
        <div className="flex size-8.5 flex-none items-center justify-center rounded-full border-[1.2px] border-gold font-display text-base text-gold">
          N
        </div>
        <div className="min-w-0">
          <div className="truncate font-display text-sm tracking-wide text-ink">PLATAFORMA</div>
          <div className="text-[10px] tracking-wide text-muted-2">ADMINISTRAÇÃO</div>
        </div>
      </div>

      <nav className="flex flex-1 flex-col gap-0.5 overflow-y-auto p-2.5">
        {ITEMS.map((item) => {
          const Icon = item.icon
          return (
            <NavLink
              key={item.to}
              to={item.to}
              end={item.end}
              className={({ isActive }) =>
                cn(
                  'flex items-center gap-2.5 rounded-lg px-2.5 py-2.5 text-[13.5px] transition-colors hover:bg-white/5',
                  isActive ? 'bg-accent font-semibold text-ink-gold' : 'text-foreground/80',
                )
              }
            >
              {({ isActive }) => (
                <>
                  <Icon className="size-4 flex-none" strokeWidth={1.7} color={isActive ? 'var(--gold)' : '#8d8d88'} />
                  <span className="truncate">{item.label}</span>
                </>
              )}
            </NavLink>
          )
        })}
      </nav>

      <div className="border-t border-border p-3">
        <InstallAppButton variante="menu" className="mb-1" />
        <div className="mb-2 px-1.5 text-[11.5px] text-muted-2 truncate">{platform?.email}</div>
        <button
          onClick={sair}
          className="flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-[13px] text-foreground/80 transition-colors hover:bg-white/5"
        >
          <LogOut className="size-4" strokeWidth={1.7} /> Sair
        </button>
      </div>
    </aside>
  )
}
