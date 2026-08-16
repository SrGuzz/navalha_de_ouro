import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { apiGet, apiPost } from '@/lib/http'
import type { Avaliacao } from '@/types/domain'

export interface AvaliacaoDestaque {
  id: string
  nome: string
  estrelas: number
  comentario: string
}

/** Depoimentos do site: as últimas 5 avaliações 5 estrelas com comentário. */
export function useAvaliacoesDestaque() {
  return useQuery({
    queryKey: ['avaliacoes', 'destaques'],
    queryFn: () => apiGet<AvaliacaoDestaque[]>('/api/avaliacoes/destaques'),
  })
}

/** Avaliações do cliente — usado para saber quais atendimentos já foram avaliados. */
export function useAvaliacoesDoCliente(clienteId: string | undefined) {
  return useQuery({
    queryKey: ['avaliacoes', clienteId],
    queryFn: () => apiGet<Avaliacao[]>(`/api/avaliacoes?clienteId=${clienteId}`),
    enabled: !!clienteId,
  })
}

export interface NovaAvaliacao {
  clienteId: string
  agendamentoId: string
  estrelas: number
  comentario?: string
}

export function useCreateAvaliacao() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (payload: NovaAvaliacao) => apiPost<{ id: string }>('/api/avaliacoes', payload),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['avaliacoes'] })
      qc.invalidateQueries({ queryKey: ['barbeiros'] }) // a reputação do barbeiro muda
    },
  })
}
