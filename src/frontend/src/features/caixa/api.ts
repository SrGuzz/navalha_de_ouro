import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { apiDelete, apiGet, apiPatch, apiPost } from '@/lib/http'
import type { Comanda } from '@/types/domain'

export function useComandas() {
  return useQuery({ queryKey: ['comandas'], queryFn: () => apiGet<Comanda[]>('/api/comandas') })
}

export interface AbrirComandaPayload {
  /** Abrir a partir de um agendamento (herda cliente/barbeiro e o serviço). */
  agendamentoId?: string
  /** Ou avulsa: cliente escolhido na hora. */
  clienteId?: string
  barbeiroId?: string
}

export function useCreateComanda() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (payload: AbrirComandaPayload) => apiPost<Comanda>('/api/comandas', payload),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['comandas'] }),
  })
}

export interface AddItemPayload {
  tipo: 'servico' | 'produto'
  servicoId?: string
  produtoId?: string
  quantidade?: number
  observacao?: string
}

export function useAddComandaItem() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: ({ comandaId, item }: { comandaId: string; item: AddItemPayload }) =>
      apiPost<Comanda>(`/api/comandas/${comandaId}/itens`, item),
    // Lançar produto baixa o estoque — reflete na tela de Estoque também.
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['comandas'] })
      qc.invalidateQueries({ queryKey: ['produtos'] })
    },
  })
}

export function useRemoveComandaItem() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: ({ comandaId, itemId }: { comandaId: string; itemId: string }) =>
      apiDelete(`/api/comandas/${comandaId}/itens/${itemId}`),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['comandas'] })
      qc.invalidateQueries({ queryKey: ['produtos'] })
    },
  })
}

export function useUpdateComanda() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: ({ id, patch }: { id: string; patch: Partial<Comanda> }) =>
      apiPatch<Comanda>(`/api/comandas/${id}`, patch),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['comandas'] }),
  })
}
