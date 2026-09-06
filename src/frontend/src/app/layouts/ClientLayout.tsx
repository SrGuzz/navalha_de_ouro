import { Outlet, useLocation, useNavigate } from 'react-router-dom'
import { ArrowLeft } from 'lucide-react'
import { cn } from '@/lib/utils'
import { CLIENT_TAB_PATHS, ClientTabBar } from '@/features/booking/ClientTabBar'

export function ClientLayout() {
  const navigate = useNavigate()
  const location = useLocation()
  // Barra inferior só nas telas principais (Início/Agendamentos/Perfil); nos
  // fluxos (wizard, PIX, checkout) ela sai do caminho.
  const mostrarTabs = CLIENT_TAB_PATHS.includes(location.pathname)

  return (
    <div className="flex min-h-screen justify-center bg-[#0b0b0b]">
      <button
        onClick={() => navigate('/admin')}
        className="fixed top-3.5 left-3.5 z-[150] flex items-center gap-1.5 rounded-full border border-border bg-surface-3 px-3 py-1.5 text-xs text-foreground/80 hover:border-gold hover:text-gold"
      >
        <ArrowLeft className="size-3.5" /> Painel admin
      </button>
      <div className={cn('relative min-h-screen w-full max-w-[430px] border-r border-l border-[#222] bg-[#121212]', mostrarTabs && 'pb-20')}>
        <Outlet />
        {mostrarTabs && <ClientTabBar />}
      </div>
    </div>
  )
}
