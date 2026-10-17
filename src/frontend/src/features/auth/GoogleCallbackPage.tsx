import { useEffect, useRef } from 'react'
import { useNavigate } from 'react-router-dom'
import { useQueryClient } from '@tanstack/react-query'
import { authIsCurrent, authSnapshot, useAuthStore } from '@/store/auth-store'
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
  const ativo = useRef(false)

  useEffect(() => {
    ativo.current = true
    const cleanup = () => { ativo.current = false }
    if (jaTratado.current) return cleanup
    jaTratado.current = true
    const snapshot = authSnapshot('cliente')

    const token = new URLSearchParams(window.location.hash.slice(1)).get('token')
    window.history.replaceState(null, '', window.location.pathname)
    if (!token) {
      navigate('/login?erro=google', { replace: true })
      return cleanup
    }

    meClienteComToken(token)
      .then(async (cliente) => {
        if (!ativo.current || !authIsCurrent(snapshot)) return
        if (!await setCliente(token, cliente, snapshot, () => ativo.current)) return
        const committed = authSnapshot('cliente')
        if (!ativo.current || committed.token !== token || committed.revision !== snapshot.revision + 1 || !authIsCurrent(committed)) return
        qc.clear()
        navigate(cliente.telefoneVerificado ? '/conta' : '/conta?completar=telefone', { replace: true })
      })
      .catch(() => { if (ativo.current && authIsCurrent(snapshot)) navigate('/login?erro=google', { replace: true }) })
    return cleanup
  }, [navigate, setCliente, qc])

  return (
    <div className="flex min-h-screen items-center justify-center bg-background text-sm text-muted-foreground">
      Entrando com o Google…
    </div>
  )
}
