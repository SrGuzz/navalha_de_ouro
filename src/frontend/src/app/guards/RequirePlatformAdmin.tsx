import { Navigate, Outlet, useLocation } from 'react-router-dom'
import { useAuthStore } from '@/store/auth-store'

/** Protege o painel da plataforma: sem sessão de platform admin → login. */
export function RequirePlatformAdmin() {
  const platform = useAuthStore((s) => s.platform)
  const location = useLocation()

  if (!platform) {
    const redirect = encodeURIComponent(location.pathname + location.search)
    return <Navigate to={`/platform/login?redirect=${redirect}`} replace />
  }

  return <Outlet />
}
