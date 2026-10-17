import { useEffect, useState } from 'react'
import { Navigate, Outlet, useLocation, useNavigate } from 'react-router-dom'
import { LayoutDashboard, Loader2 } from 'lucide-react'
import { cn } from '@/lib/utils'
import { CLIENT_TAB_PATHS, ClientTabBar } from '@/features/booking/ClientTabBar'
import { ClientTopNav } from '@/features/booking/ClientTopNav'
import { useEmPreparacao } from '@/features/booking/useEmPreparacao'
import { AparenciaDoSite } from '@/features/booking/AparenciaDoSite'
import { authSnapshot, authIsCurrent, useAuthStore } from '@/store/auth-store'
import { meAdminComToken } from '@/features/auth/api'

export function ClientLayout() {
  const navigate = useNavigate()
  const location = useLocation()
  const adminToken = useAuthStore((s) => s.adminToken)
  const admin = useAuthStore((s) => s.admin)
  const clienteToken = useAuthStore((s) => s.clienteToken)
  const clearAdmin = useAuthStore((s) => s.clearAdmin)
  const [adminValido, setAdminValido] = useState(false)
  const mostrarRetornoAdmin = Boolean(clienteToken && admin && adminToken && adminValido)
  // Barbearia em preparação: só o Início (com o aviso) fica acessível.
  const { emPreparacao, carregando } = useEmPreparacao()
  const naHome = location.pathname === '/'
  // Barra inferior só nas telas principais (Início/Agendamentos/Planos/Perfil); nos
  // fluxos (wizard, PIX, checkout) ela sai do caminho.
  const mostrarTabs = CLIENT_TAB_PATHS.includes(location.pathname) && !emPreparacao
  // Desktop (>= 768px): a vitrine usa a largura toda, as demais telas de
  // navegação um container largo, e os fluxos (agendar, PIX, cartão,
  // checkout, assinaturas) uma coluna central. --client-col alinha as barras
  // fixas de ação dos fluxos à coluna.
  const largura =
    location.pathname === '/' ? 'total' : CLIENT_TAB_PATHS.includes(location.pathname) ? 'larga' : 'coluna'

  // Não divulga a rota administrativa na navegação pública. O retorno ao
  // painel só aparece quando há, ao mesmo tempo, uma sessão de cliente e uma
  // sessão administrativa válida (administrador navegando como cliente).
  useEffect(() => {
    if (!clienteToken || !admin || !adminToken) {
      setAdminValido(false)
      return
    }

    let ativo = true
    const snapshot = authSnapshot('admin')
    setAdminValido(false)
    meAdminComToken(adminToken)
      .then(() => {
        if (!ativo || !authIsCurrent(snapshot)) return
        setAdminValido(true)
      })
      .catch(() => {
        if (ativo) void clearAdmin(snapshot)
      })

    return () => {
      ativo = false
    }
  }, [admin, adminToken, clienteToken, clearAdmin])

  if (emPreparacao && !naHome) return <Navigate to="/" replace />

  return (
    <div className="min-h-screen bg-site-backdrop">
      <AparenciaDoSite />
      {/* Em preparação a página inicial é só o aviso: sem logo nem menu. */}
      {!emPreparacao && <ClientTopNav />}
      {mostrarRetornoAdmin && (
        <button
          onClick={() => navigate('/admin')}
          className="fixed top-3.5 left-3.5 z-[150] flex items-center md:top-auto md:bottom-4 gap-1.5 rounded-full border border-border bg-surface-3 px-3 py-1.5 text-xs text-foreground/80 hover:border-gold hover:text-gold"
        >
          <LayoutDashboard className="size-3.5" />
          Painel admin
        </button>
      )}
      <div
        className={cn(
          'relative mx-auto min-h-screen w-full max-w-[430px] border-r border-l border-site-line bg-site-surface [--client-col:430px]',
          largura === 'total' && 'md:max-w-none md:border-x-0 md:[--client-col:100%]',
          largura === 'larga' && 'md:max-w-[1180px] md:border-x-0 md:bg-transparent md:[--client-col:1180px]',
          largura === 'coluna' && 'md:max-w-[640px] md:[--client-col:640px]',
          'md:min-h-[calc(100vh-64px)]',
          mostrarTabs && 'pb-20 md:pb-0',
        )}
      >
        {carregando && !naHome ? (
          // Até saber se a barbearia está pronta, nenhuma tela do fluxo aparece vazia.
          <div className="flex items-center justify-center py-24 text-muted-foreground" role="status" aria-label="Carregando">
            <Loader2 className="size-5 animate-spin" />
          </div>
        ) : (
          <Outlet />
        )}
        {mostrarTabs && <ClientTabBar />}
      </div>
    </div>
  )
}
