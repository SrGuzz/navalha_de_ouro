import { useEffect, useRef } from 'react'
import { useNavigate } from 'react-router-dom'
import { useQueryClient } from '@tanstack/react-query'
import { useAuthStore } from '@/store/auth-store'
import { meClienteComToken } from './api'

/**
 * Retorno do OAuth do Google: o backend entrega o token no fragmento da URL,
 * que nunca é enviado ao servidor. O fragmento é apagado antes de validar.
 * Buscamos a conta com esse token, abrimos a sessão do cliente e seguimos para
 * /conta. Sem token válido, volta ao login com aviso.
 */
export function GoogleCallbackPage() {
  const navigate = useNavigate()
  const setCliente = useAuthStore((s) => s.setCliente)
  const qc = useQueryClient()
  const jaTratado = useRef(false)

  useEffect(() => {
    if (jaTratado.current) return
    jaTratado.current = true

    const token = new URLSearchParams(window.location.hash.slice(1)).get('token')
    window.history.replaceState(null, '', window.location.pathname)
    if (!token) {
      navigate('/login?erro=google', { replace: true })
      return
    }

    meClienteComToken(token)
      .then((cliente) => {
        // Sessão que entra começa com cache limpo (keys não são tenant-scoped).
        qc.clear()
        setCliente(token, cliente)
        navigate(cliente.telefoneVerificado ? '/conta' : '/conta?completar=telefone', { replace: true })
      })
      .catch(() => navigate('/login?erro=google', { replace: true }))
  }, [navigate, setCliente, qc])

  return (
    <div className="flex min-h-screen items-center justify-center bg-background text-sm text-muted-foreground">
      Entrando com o Google…
    </div>
  )
}
