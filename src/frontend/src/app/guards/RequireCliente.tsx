import { Navigate, Outlet, useLocation } from 'react-router-dom'
import { useAuthStore } from '@/store/auth-store'

/** Protege a área do cliente: sem sessão, manda para o login guardando o destino. */
export function RequireCliente() {
  const cliente = useAuthStore((s) => s.cliente)
  const location = useLocation()

  if (!cliente) {
    const redirect = encodeURIComponent(location.pathname + location.search)
    return <Navigate to={`/login?redirect=${redirect}`} replace />
  }

  return <Outlet />
}
