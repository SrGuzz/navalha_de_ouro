import { Outlet, useNavigate } from 'react-router-dom'
import { ArrowLeft } from 'lucide-react'

export function ClientLayout() {
  const navigate = useNavigate()

  return (
    <div className="flex min-h-screen justify-center bg-[#0b0b0b]">
      <button
        onClick={() => navigate('/admin')}
        className="fixed top-3.5 left-3.5 z-[150] flex items-center gap-1.5 rounded-full border border-border bg-surface-3 px-3 py-1.5 text-xs text-foreground/80 hover:border-gold hover:text-gold"
      >
        <ArrowLeft className="size-3.5" /> Painel admin
      </button>
      <div className="relative min-h-screen w-full max-w-[430px] border-r border-l border-[#222] bg-[#121212]">
        <Outlet />
      </div>
    </div>
  )
}
