import { useEffect, useState } from 'react'
import { Navigate, Outlet, useLocation } from 'react-router-dom'
import { useAuthStore } from '@/store/auth-store'
import { exchangeHandoff } from '@/features/onboarding/api'

/** Protege o painel: sem sessão de admin, manda para /admin/login. */
export function RequireAdmin() {
  const admin = useAuthStore((s) => s.admin)
  const setAdmin = useAuthStore((s) => s.setAdmin)
  const location = useLocation()
  const [trocando, setTrocando] = useState(false)

  // Handoff do onboarding: chega a ?onboarding_handoff=CODE vindo do cadastro
  // (possivelmente de outro domínio). Troca o código pela sessão do owner aqui,
  // no destino — o token real nunca trafega na URL.
  useEffect(() => {
    if (admin) return
    const code = new URLSearchParams(location.search).get('onboarding_handoff')
    if (!code) return
    setTrocando(true)
    exchangeHandoff(code)
      .then(({ token, user }) => {
        setAdmin(token, user)
        // Limpa o parâmetro da URL.
        window.history.replaceState({}, '', location.pathname)
      })
      .catch(() => {})
      .finally(() => setTrocando(false))
  }, [admin, location.pathname, location.search, setAdmin])

  if (trocando) {
    return <div className="flex min-h-screen items-center justify-center text-sm text-muted-foreground">Preparando seu ambiente…</div>
  }

  if (!admin) {
    const temHandoff = new URLSearchParams(location.search).get('onboarding_handoff')
    if (temHandoff) {
      // Aguarda o efeito de troca resolver antes de decidir redirecionar.
      return <div className="flex min-h-screen items-center justify-center text-sm text-muted-foreground">Preparando seu ambiente…</div>
    }
    const redirect = encodeURIComponent(location.pathname + location.search)
    return <Navigate to={`/admin/login?redirect=${redirect}`} replace />
  }

  return <Outlet />
}
