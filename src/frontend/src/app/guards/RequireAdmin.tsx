import { Navigate, Outlet, useLocation } from 'react-router-dom'
import { useAuthStore } from '@/store/auth-store'

/** Protege o painel: sem sessão de admin, manda para /admin/login. */
export function RequireAdmin() {
  const admin = useAuthStore((s) => s.admin)
  const location = useLocation()

  if (!admin) {
    const redirect = encodeURIComponent(location.pathname + location.search)
    return <Navigate to={`/admin/login?redirect=${redirect}`} replace />
  }

  return <Outlet />
}
