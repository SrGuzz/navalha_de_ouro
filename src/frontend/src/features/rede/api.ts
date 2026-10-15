import { useQuery } from '@tanstack/react-query'
import { apiGet } from '@/lib/http'

export interface UnidadeDaRede {
  id: string
  nome: string
  /** A barbearia deste endereço. */
  atual: boolean
  matriz: boolean
  /** Endereço do painel da unidade, montado pelo servidor (nunca pelo navegador). */
  url: string
}

export interface UnidadesDaRede {
  rede: { id: string; nome: string } | null
  unidades: UnidadeDaRede[]
}

/**
 * Unidades da mesma rede, para o "Trocar de unidade". Só lista: abrir outra
 * unidade leva ao endereço dela, onde vale o login daquela barbearia.
 * Barbearia independente → `{ rede: null, unidades: [] }`.
 */
export function useUnidadesDaRede(enabled = true) {
  return useQuery({
    queryKey: ['rede', 'unidades'],
    queryFn: () => apiGet<UnidadesDaRede>('/api/rede/unidades'),
    // Só com sessão do painel ativa (mesmo motivo das notificações).
    enabled,
    staleTime: 5 * 60_000,
  })
}
