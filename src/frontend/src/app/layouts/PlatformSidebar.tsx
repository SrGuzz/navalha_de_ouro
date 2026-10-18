import { useRef } from 'react'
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
  Menu,
  Network,
} from 'lucide-react'
import { cn } from '@/lib/utils'
import { authIsCurrent, authSnapshot, useAuthStore } from '@/store/auth-store'
import { logoutPlatform } from '@/features/platform/api'
import { InstallAppButton } from '@/pwa/InstallAppButton'
import { useUIStore } from '@/store/ui-store'
import { MobileNavSheet } from './MobileNavSheet'
import { AwCodeLogo } from '@/features/landing/components/Marcas'

const ITEMS = [
  { to: '/platform', label: 'Dashboard', icon: LayoutDashboard, end: true },
  { to: '/platform/tenants', label: 'Tenants', icon: Building2 },
  { to: '/platform/redes', label: 'Redes', icon: Network },
  { to: '/platform/planos', label: 'Planos', icon: Package },
  { to: '/platform/assinaturas', label: 'Assinaturas', icon: CreditCard },
  { to: '/platform/faturas', label: 'Faturas SaaS', icon: ReceiptText },
  { to: '/platform/pagamentos', label: 'Pagamentos', icon: Wallet },
  { to: '/platform/whatsapp', label: 'WhatsApp', icon: MessageCircle },
  { to: '/platform/admins', label: 'Platform Admins', icon: ShieldCheck },
  { to: '/platform/auditoria', label: 'Auditoria', icon: ScrollText },
]

/** Conteúdo do menu da plataforma: usado no menu lateral e na gaveta do celular. */
function PlatformNav({ onNavigate }: { onNavigate?: () => void }) {
  const navigate = useNavigate()
  const platform = useAuthStore((s) => s.platform)
  const clearPlatform = useAuthStore((s) => s.clearPlatform)
  const qc = useQueryClient()
  const saindo = useRef<string | null>(null)

  async function sair() {
    const snapshot = authSnapshot('platform')
    if (!snapshot.token || saindo.current === snapshot.token) return
    saindo.current = snapshot.token
    try {
      // Fecha a sessão antes de aguardar rede; o POST usa sempre o PAT que saiu.
      const cleared = await clearPlatform(snapshot).catch(() => false)
      const revocation = logoutPlatform(snapshot.token)
      const current = authSnapshot('platform')
      if (cleared && current.token === null && current.revision === snapshot.revision + 1 && authIsCurrent(current)) {
        onNavigate?.()
        qc.clear()
        navigate('/platform/login', { replace: true })
      }
      // Nenhum efeito local depende da resposta: 401/falha tardia não atinge
      // login novo, e a indisponibilidade não agenda reenvio do PAT.
      await revocation
    } finally {
      if (saindo.current === snapshot.token) saindo.current = null
    }
  }

  return (
    <>
      <div className="flex items-center gap-2.5 border-b border-border px-4.5 py-4">
        <AwCodeLogo tamanho={18} className="flex-none" />
        <div className="min-w-0">
          <div className="truncate font-display text-sm tracking-wide text-ink">PLATAFORMA</div>
          <div className="text-[10px] tracking-wide text-muted-2">ADMINISTRAÇÃO</div>
        </div>
      </div>

      <nav aria-label="Menu da plataforma" className="flex flex-1 flex-col gap-0.5 overflow-y-auto p-2.5">
        {ITEMS.map((item) => {
          const Icon = item.icon
          return (
            <NavLink
              key={item.to}
              to={item.to}
              end={item.end}
              onClick={onNavigate}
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
    </>
  )
}

/** Menu lateral fixo (a partir de 768px). */
export function PlatformSidebar() {
  return (
    <aside className="sticky top-0 hidden h-screen w-60 flex-none flex-col border-r border-border bg-surface-1 md:flex">
      <PlatformNav />
    </aside>
  )
}

/** Celular: barra superior com o botão de menu e a gaveta de navegação. */
export function PlatformMobileBar() {
  const aberto = useUIStore((s) => s.mobileNavOpen)
  const setAberto = useUIStore((s) => s.setMobileNavOpen)

  return (
    <>
      <header className="sticky top-0 z-40 flex h-14 items-center gap-2 border-b border-border bg-surface-1 px-3 md:hidden">
        <button
          type="button"
          onClick={() => setAberto(true)}
          aria-label="Abrir menu"
          className="flex size-9 items-center justify-center rounded-lg text-muted-foreground hover:bg-white/5 hover:text-foreground"
        >
          <Menu className="size-5" strokeWidth={1.8} />
        </button>
        <div className="font-display text-sm tracking-wide text-ink">PLATAFORMA</div>
      </header>
      <MobileNavSheet open={aberto} onOpenChange={setAberto} titulo="Menu da plataforma">
        <div className="flex h-full flex-col">
          <PlatformNav onNavigate={() => setAberto(false)} />
        </div>
      </MobileNavSheet>
    </>
  )
}
