import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { apiDelete, apiGet, apiPatch, apiPost } from '@/lib/http'

export type PeriodoEspera = 'qualquer' | 'manha' | 'tarde' | 'noite'
export type StatusEspera = 'aguardando' | 'avisado' | 'atendido' | 'cancelado'

export interface PedidoEspera {
  id: string
  clienteId: string
  /** Só para a equipe. */
  clienteNome: string | null
  clienteTelefone: string | null
  servicoId: string | null
  servicoNome: string | null
  duracaoMin: number | null
  barbeiroId: string | null
  barbeiroNome: string | null
  data: string
  periodo: PeriodoEspera
  observacao: string | null
  status: StatusEspera
  avisadoEm: string | null
  criadoEm: string | null
}

export interface NovoPedidoEspera {
  /** Só a equipe informa (o cliente entra para si). */
  clienteId?: string
  data: string
  servicoId?: string | null
  barbeiroId?: string | null
  periodo?: PeriodoEspera
  observacao?: string
}

export const PERIODOS: Record<PeriodoEspera, string> = {
  qualquer: 'Qualquer horário',
  manha: 'Manhã (até 12h)',
  tarde: 'Tarde (12h–18h)',
  noite: 'Noite (a partir das 18h)',
}

/** Equipe: pedidos em aberto (de um dia, quando informado). Cliente: os próprios. */
export function useListaEspera(data?: string, enabled = true) {
  return useQuery({
    queryKey: ['lista-espera', data ?? 'todos'],
    queryFn: () => apiGet<PedidoEspera[]>(`/api/lista-espera${data ? `?data=${data}` : ''}`),
    enabled,
  })
}

export function useEntrarListaEspera() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (payload: NovoPedidoEspera) => apiPost<PedidoEspera>('/api/lista-espera', payload),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['lista-espera'] }),
  })
}

export function useSairListaEspera() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (id: string) => apiDelete(`/api/lista-espera/${id}`),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['lista-espera'] }),
  })
}

export function useAtualizarListaEspera() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: ({ id, status }: { id: string; status: Exclude<StatusEspera, 'avisado'> }) =>
      apiPatch<PedidoEspera>(`/api/lista-espera/${id}`, { status }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['lista-espera'] }),
  })
}
