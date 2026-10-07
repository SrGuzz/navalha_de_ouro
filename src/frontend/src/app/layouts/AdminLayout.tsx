import { useEffect } from 'react'
import { Outlet } from 'react-router-dom'
import { useQueryClient } from '@tanstack/react-query'
import { AdminMobileNav, AdminSidebar } from './AdminSidebar'
import { AdminTopbar } from './AdminTopbar'
import { AvisoEquipe, AvisoTolerancia, PainelRestrito } from './PainelRestrito'
import { useSessionStore } from '@/store/session-store'
import { useUIStore } from '@/store/ui-store'
import { useAuthStore } from '@/store/auth-store'
import { SUBSCRIPTION_INACTIVE_EVENT } from '@/lib/http'
import { billingKeys, useBillingStatus, type BillingStatus } from '@/features/faturas/api'

const BREAKPOINT = '(max-width: 1024px)'

/**
 * Decide o painel pela situação da mensalidade ANTES de montar qualquer tela
 * (sem piscar o painel completo): liberado → painel normal; restrito → dono vê
 * só Faturas, equipe vê um aviso. Um 403 `subscription_inactive` em qualquer
 * chamada reavalia a situação; pagar em Faturas libera sem novo login.
 */
export function AdminLayout() {
  const admin = useAuthStore((s) => s.admin)
  const qc = useQueryClient()
  const status = useBillingStatus(!!admin)

  useEffect(() => {
    const reavaliar = () => {
      // Várias chamadas recusadas juntas viram UMA reconsulta.
      if (qc.isFetching({ queryKey: billingKeys.status }) === 0) {
        void qc.invalidateQueries({ queryKey: billingKeys.status })
      }
    }
    window.addEventListener(SUBSCRIPTION_INACTIVE_EVENT, reavaliar)
    return () => window.removeEventListener(SUBSCRIPTION_INACTIVE_EVENT, reavaliar)
  }, [qc])

  if (admin && status.isPending) {
    return (
      <div className="flex min-h-screen items-center justify-center text-sm text-muted-foreground" role="status">
        Carregando o painel…
      </div>
    )
  }

  // Falha ao consultar a situação não derruba o painel: o backend continua
  // bloqueando o que for preciso e a próxima recusa reavalia.
  const situacao = status.data
  if (situacao && !situacao.access) {
    return situacao.canManage ? (
      <PainelRestrito />
    ) : (
      <AvisoEquipe status={situacao} onVerificar={() => void status.refetch()} verificando={status.isFetching} />
    )
  }

  return <PainelCompleto situacao={situacao} />
}

function PainelCompleto({ situacao }: { situacao: BillingStatus | undefined }) {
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
        {situacao && <AvisoTolerancia status={situacao} />}
        <main className="min-w-0 flex-1 p-4 sm:p-5 lg:p-6.5">
          <Outlet />
        </main>
      </div>
    </div>
  )
}
