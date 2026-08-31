import { useEffect, useRef } from 'react'
import { useNavigate, useSearchParams } from 'react-router-dom'
import { useQueryClient } from '@tanstack/react-query'
import { useAuthStore } from '@/store/auth-store'
import { meClienteComToken } from './api'

/**
 * Retorno do OAuth do Google: o backend redireciona para cá com ?token=...
 * Buscamos a conta com esse token, abrimos a sessão do cliente e seguimos para
 * /conta. Sem token válido, volta ao login com aviso.
 */
export function GoogleCallbackPage() {
  const navigate = useNavigate()
  const [params] = useSearchParams()
  const setCliente = useAuthStore((s) => s.setCliente)
  const qc = useQueryClient()
  const jaTratado = useRef(false)

  useEffect(() => {
    if (jaTratado.current) return
    jaTratado.current = true

    const token = params.get('token')
    if (!token) {
      navigate('/login?erro=google', { replace: true })
      return
    }

    meClienteComToken(token)
      .then((cliente) => {
        // Sessão que entra começa com cache limpo (keys não são tenant-scoped).
        qc.clear()
        setCliente(token, cliente)
        navigate('/conta', { replace: true })
      })
      .catch(() => navigate('/login?erro=google', { replace: true }))
  }, [params, navigate, setCliente, qc])

  return (
    <div className="flex min-h-screen items-center justify-center bg-[#0b0b0b] text-sm text-muted-foreground">
      Entrando com o Google…
    </div>
  )
}
