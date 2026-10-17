import { useEffect, useRef } from 'react'
import { useNavigate } from 'react-router-dom'
import { useQueryClient } from '@tanstack/react-query'
import { authIsCurrent, authSnapshot, useAuthStore } from '@/store/auth-store'
import { useSessionStore } from '@/store/session-store'
import { meAdminComToken } from './api'

/**
 * Retorno do "Entrar com Google" do painel: o backend entrega o token no
 * fragmento da URL (nunca enviado ao servidor), que é apagado antes de
 * validar. Com a sessão confirmada em /api/auth/me, abre o painel.
 */
export function AdminGoogleCallbackPage() {
  const navigate = useNavigate()
  const setAdmin = useAuthStore((s) => s.setAdmin)
  const setPerfil = useSessionStore((s) => s.setPerfil)
  const qc = useQueryClient()
  const jaTratado = useRef(false)
  const ativo = useRef(false)

  useEffect(() => {
    ativo.current = true
    const cleanup = () => { ativo.current = false }
    if (jaTratado.current) return cleanup
    jaTratado.current = true
    const snapshot = authSnapshot('admin')

    const token = new URLSearchParams(window.location.hash.slice(1)).get('token')
    window.history.replaceState(null, '', window.location.pathname)
    if (!token) {
      navigate('/admin/login?erro=google', { replace: true })
      return cleanup
    }

    meAdminComToken(token)
      .then(async (user) => {
        if (!ativo.current || !authIsCurrent(snapshot)) return
        if (!await setAdmin(token, user, snapshot, () => ativo.current)) return
        const committed = authSnapshot('admin')
        if (!ativo.current || committed.token !== token || committed.revision !== snapshot.revision + 1 || !authIsCurrent(committed)) return
        qc.clear()
        setPerfil(user.perfil)
        navigate('/admin', { replace: true })
      })
      .catch(() => { if (ativo.current && authIsCurrent(snapshot)) navigate('/admin/login?erro=google', { replace: true }) })
    return cleanup
  }, [navigate, setAdmin, setPerfil, qc])

  return (
    <div className="flex min-h-screen items-center justify-center bg-background text-sm text-muted-foreground">
      Entrando com o Google…
    </div>
  )
}
