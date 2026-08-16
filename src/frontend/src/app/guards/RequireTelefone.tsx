import { Navigate, Outlet } from 'react-router-dom'
import { useAuthStore } from '@/store/auth-store'

/**
 * Exige telefone cadastrado para acessar o fluxo de agendamento. Contas criadas
 * via Google nascem sem telefone; até informá-lo, o cliente é mandado para a
 * conta (com aviso) e não consegue agendar. Fica aninhado sob RequireCliente,
 * então aqui já existe um cliente logado.
 */
export function RequireTelefone() {
  const cliente = useAuthStore((s) => s.cliente)

  if (cliente && !cliente.telefone?.trim()) {
    return <Navigate to="/conta?completar=telefone" replace />
  }

  return <Outlet />
}
