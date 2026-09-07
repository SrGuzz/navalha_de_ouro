import { useQuery } from '@tanstack/react-query'
import { apiGet } from '@/lib/http'
import type { Notificacao } from '@/types/domain'

/**
 * Notificações do painel — derivadas dos dados vivos pelo backend. Faz polling
 * leve para o sino refletir novos agendamentos/alertas sem recarregar a página.
 */
export function useNotificacoes() {
  return useQuery({
    queryKey: ['notificacoes'],
    queryFn: () => apiGet<Notificacao[]>('/api/notificacoes'),
    refetchInterval: 60_000,
    staleTime: 30_000,
  })
}
