import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { apiDelete, apiGet, apiPatch, apiPost } from '@/lib/http'
import type { Produto } from '@/types/domain'

export function useProdutos() {
  return useQuery({ queryKey: ['produtos'], queryFn: () => apiGet<Produto[]>('/api/produtos') })
}

export interface ProdutoPayload {
  nome: string
  categoria: Produto['categoria']
  quantidade: number
  minimo: number
  custo: number
  /** null limpa o preço de venda (insumo sem revenda). */
  venda: number | null
}

export function useCreateProduto() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (payload: ProdutoPayload) => apiPost<Produto>('/api/produtos', payload),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['produtos'] }),
  })
}

export function useUpdateProduto() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: ({ id, patch }: { id: string; patch: Partial<ProdutoPayload> }) =>
      apiPatch<Produto>(`/api/produtos/${id}`, patch),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['produtos'] }),
  })
}

export function useDeleteProduto() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (id: string) => apiDelete(`/api/produtos/${id}`),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['produtos'] }),
  })
}
