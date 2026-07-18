import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { apiGet, apiPatch } from '@/lib/http'
import type { Comanda } from '@/types/domain'

export function useComandas() {
  return useQuery({ queryKey: ['comandas'], queryFn: () => apiGet<Comanda[]>('/api/comandas') })
}

export function useUpdateComanda() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: ({ id, patch }: { id: string; patch: Partial<Comanda> }) =>
      apiPatch<Comanda>(`/api/comandas/${id}`, patch),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['comandas'] }),
  })
}
