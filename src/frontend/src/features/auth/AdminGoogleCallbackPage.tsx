import { useEffect, useRef } from 'react'
import { useNavigate } from 'react-router-dom'
import { useQueryClient } from '@tanstack/react-query'
import { useAuthStore } from '@/store/auth-store'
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

  useEffect(() => {
    if (jaTratado.current) return
    jaTratado.current = true

    const token = new URLSearchParams(window.location.hash.slice(1)).get('token')
    window.history.replaceState(null, '', window.location.pathname)
    if (!token) {
      navigate('/admin/login?erro=google', { replace: true })
      return
    }

    meAdminComToken(token)
      .then((user) => {
        // Sessão que entra começa com cache limpo (keys não são tenant-scoped).
        qc.clear()
        setAdmin(token, user)
        setPerfil(user.perfil)
        navigate('/admin', { replace: true })
      })
      .catch(() => navigate('/admin/login?erro=google', { replace: true }))
  }, [navigate, setAdmin, setPerfil, qc])

  return (
    <div className="flex min-h-screen items-center justify-center bg-background text-sm text-muted-foreground">
      Entrando com o Google…
    </div>
  )
}
