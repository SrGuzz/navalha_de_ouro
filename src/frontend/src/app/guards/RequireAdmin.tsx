import { useEffect, useRef, useState } from 'react'
import { Navigate, Outlet, useLocation } from 'react-router-dom'
import { authSnapshot, authIsCurrent, patchAdmin, useAuthStore } from '@/store/auth-store'
import { useSessionStore } from '@/store/session-store'
import { exchangeHandoff } from '@/features/onboarding/api'
import { meAdminComToken } from '@/features/auth/api'

/** Protege o painel: sem sessão de admin, manda para /admin/login. */
export function RequireAdmin() {
  const adminToken = useAuthStore((s) => s.adminToken)
  const admin = useAuthStore((s) => s.admin)
  const setAdmin = useAuthStore((s) => s.setAdmin)
  const clearAdmin = useAuthStore((s) => s.clearAdmin)
  const location = useLocation()
  const [trocando, setTrocando] = useState(false)
  const [sessaoValidada, setSessaoValidada] = useState<string | null>(null)
  const handoff = useRef<{code: string; promise: ReturnType<typeof exchangeHandoff>} | null>(null)

  // Handoff do onboarding: chega a ?onboarding_handoff=CODE vindo do cadastro
  // (possivelmente de outro domínio). Troca o código pela sessão do owner aqui,
  // no destino — o token real nunca trafega na URL.
  useEffect(() => {
    if (admin) return
    const code = new URLSearchParams(location.search).get('onboarding_handoff')
    if (!code) return
    const snapshot = authSnapshot('admin')
    let ativo = true
    setTrocando(true)
    // StrictMode probes effects twice; the one-use handoff has one request.
    if (handoff.current?.code !== code) handoff.current = {code, promise: exchangeHandoff(code)}
    handoff.current.promise
      .then(async ({ token, user }) => {
        if (!ativo || !await setAdmin(token, user, snapshot)) return
        // Limpa o parâmetro da URL.
        window.history.replaceState({}, '', location.pathname)
      })
      .catch(() => {})
      .finally(() => setTrocando(false))
    return () => { ativo = false }
  }, [admin, location.pathname, location.search, setAdmin])

  // O usuário persistido no localStorage não prova que o token ainda é válido.
  // Antes de montar qualquer tela do painel, confirma a sessão no backend para
  // evitar que um painel antigo apareça por um instante e só depois receba 401.
  useEffect(() => {
    if (!admin || !adminToken) {
      setSessaoValidada(null)
      return
    }

    let ativo = true
    const snapshot = authSnapshot('admin')
    setSessaoValidada(null)
    meAdminComToken(adminToken)
      .then(async (user) => {
        if (!ativo || !authIsCurrent(snapshot)) return
        if (user.perfil !== admin.perfil || user.nome !== admin.nome || user.temaPainel !== admin.temaPainel) {
          if (!await patchAdmin(snapshot, user) || !ativo) return
        }
        useSessionStore.getState().setPerfil(user.perfil)
        setSessaoValidada(adminToken)
      })
      .catch(() => {
        if (ativo) void clearAdmin(snapshot)
      })

    return () => {
      ativo = false
    }
  }, [admin, adminToken, clearAdmin])

  if (trocando) {
    return <div className="flex min-h-screen items-center justify-center text-sm text-muted-foreground">Preparando seu ambiente…</div>
  }

  if (!admin || !adminToken) {
    const temHandoff = new URLSearchParams(location.search).get('onboarding_handoff')
    if (temHandoff) {
      // Aguarda o efeito de troca resolver antes de decidir redirecionar.
      return <div className="flex min-h-screen items-center justify-center text-sm text-muted-foreground">Preparando seu ambiente…</div>
    }
    const redirect = encodeURIComponent(location.pathname + location.search)
    return <Navigate to={`/admin/login?redirect=${redirect}`} replace />
  }

  if (sessaoValidada !== adminToken) {
    return <div className="flex min-h-screen items-center justify-center text-sm text-muted-foreground">Validando sua sessão…</div>
  }

  return <Outlet />
}
