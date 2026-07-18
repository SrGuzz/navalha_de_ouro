import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { apiGet, apiPatch } from '@/lib/http'
import type { Produto } from '@/types/domain'

export function useProdutos() {
  return useQuery({ queryKey: ['produtos'], queryFn: () => apiGet<Produto[]>('/api/produtos') })
}

export function useUpdateProduto() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: ({ id, patch }: { id: string; patch: Partial<Produto> }) =>
      apiPatch<Produto>(`/api/produtos/${id}`, patch),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['produtos'] }),
  })
}
