import { useQuery } from '@tanstack/react-query'
import { apiGet } from '@/lib/http'
import type { Notificacao } from '@/types/domain'

/**
 * Notificações do painel — derivadas dos dados vivos pelo backend. Faz polling
 * leve para o sino refletir novos agendamentos/alertas sem recarregar a página.
 */
export function useNotificacoes(enabled = true) {
  return useQuery({
    queryKey: ['notificacoes'],
    queryFn: () => apiGet<Notificacao[]>('/api/notificacoes'),
    // Só busca com sessão de admin ativa — evita fetch (e re-popular o cache
    // após o logout, que limpa tudo) quando ninguém está logado no painel.
    enabled,
    refetchInterval: 60_000,
    staleTime: 30_000,
  })
}
