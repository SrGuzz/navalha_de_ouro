import { useEffect, useState } from 'react'
import { Outlet, useLocation, useNavigate } from 'react-router-dom'
import { LayoutDashboard, LogIn } from 'lucide-react'
import { cn } from '@/lib/utils'
import { CLIENT_TAB_PATHS, ClientTabBar } from '@/features/booking/ClientTabBar'
import { useAuthStore } from '@/store/auth-store'
import { meAdminComToken } from '@/features/auth/api'

export function ClientLayout() {
  const navigate = useNavigate()
  const location = useLocation()
  const adminToken = useAuthStore((s) => s.adminToken)
  const admin = useAuthStore((s) => s.admin)
  const clearAdmin = useAuthStore((s) => s.clearAdmin)
  const [adminValido, setAdminValido] = useState(false)
  // Barra inferior só nas telas principais (Início/Agendamentos/Perfil); nos
  // fluxos (wizard, PIX, checkout) ela sai do caminho.
  const mostrarTabs = CLIENT_TAB_PATHS.includes(location.pathname)

  // A sessão administrativa é independente da sessão do cliente. Só chama o
  // link de "Painel admin" depois que o backend confirmar o token persistido.
  useEffect(() => {
    if (!admin || !adminToken) {
      setAdminValido(false)
      return
    }

    let ativo = true
    setAdminValido(false)
    meAdminComToken(adminToken)
      .then(() => {
        if (!ativo) return
        setAdminValido(true)
      })
      .catch(() => {
        if (ativo) clearAdmin()
      })

    return () => {
      ativo = false
    }
  }, [admin, adminToken, clearAdmin])

  const destinoAdmin = adminValido ? '/admin' : '/admin/login'

  return (
    <div className="flex min-h-screen justify-center bg-[#0b0b0b]">
      <button
        onClick={() => navigate(destinoAdmin)}
        className="fixed top-3.5 left-3.5 z-[150] flex items-center gap-1.5 rounded-full border border-border bg-surface-3 px-3 py-1.5 text-xs text-foreground/80 hover:border-gold hover:text-gold"
      >
        {adminValido ? <LayoutDashboard className="size-3.5" /> : <LogIn className="size-3.5" />}
        {adminValido ? 'Painel admin' : 'Área administrativa'}
      </button>
      <div className={cn('relative min-h-screen w-full max-w-[430px] border-r border-l border-[#222] bg-[#121212]', mostrarTabs && 'pb-20')}>
        <Outlet />
        {mostrarTabs && <ClientTabBar />}
      </div>
    </div>
  )
}
