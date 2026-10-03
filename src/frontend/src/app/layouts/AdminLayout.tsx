import { useEffect } from 'react'
import { Outlet } from 'react-router-dom'
import { AdminMobileNav, AdminSidebar } from './AdminSidebar'
import { AdminTopbar } from './AdminTopbar'
import { useSessionStore } from '@/store/session-store'
import { useUIStore } from '@/store/ui-store'
import { useAuthStore } from '@/store/auth-store'

const BREAKPOINT = '(max-width: 1024px)'

export function AdminLayout() {
  const perfil = useSessionStore((s) => s.perfil)
  const setPerfil = useSessionStore((s) => s.setPerfil)
  const adminPerfil = useAuthStore((s) => s.admin?.perfil)
  const setSidebarCollapsed = useUIStore((s) => s.setSidebarCollapsed)

  // Mantém o perfil (e a navegação) coerente com o admin logado, inclusive após
  // recarregar a página (a sessão vem persistida do localStorage).
  useEffect(() => {
    if (adminPerfil) setPerfil(adminPerfil)
  }, [adminPerfil, setPerfil])

  useEffect(() => {
    const mq = window.matchMedia(BREAKPOINT)
    setSidebarCollapsed(mq.matches)
    const onChange = (e: MediaQueryListEvent) => setSidebarCollapsed(e.matches)
    mq.addEventListener('change', onChange)
    return () => mq.removeEventListener('change', onChange)
  }, [setSidebarCollapsed])

  return (
    <div className="flex min-h-screen">
      <AdminSidebar perfil={perfil} />
      <AdminMobileNav perfil={perfil} />
      <div className="flex min-w-0 flex-1 flex-col">
        <AdminTopbar />
        <main className="min-w-0 flex-1 p-4 sm:p-5 lg:p-6.5">
          <Outlet />
        </main>
      </div>
    </div>
  )
}
