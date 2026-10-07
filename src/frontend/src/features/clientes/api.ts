import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { apiGet, apiPatch, apiPost } from '@/lib/http'
import type { Cliente } from '@/types/domain'

export function useClientes() {
  return useQuery({ queryKey: ['clientes'], queryFn: () => apiGet<Cliente[]>('/api/clientes') })
}

/** Clientes cadastrados x limite do plano (null = ilimitado). */
export function useLimiteClientes() {
  return useQuery({
    queryKey: ['clientes', 'limite'],
    queryFn: () => apiGet<{ used: number; limit: number | null }>('/api/clientes-limite'),
  })
}

export function useCreateCliente() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (payload: Partial<Cliente>) => apiPost<Cliente>('/api/clientes', payload),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['clientes'] }),
  })
}

export function useUpdateCliente() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: ({ id, patch }: { id: string; patch: Partial<Cliente> }) => apiPatch<Cliente>(`/api/clientes/${id}`, patch),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['clientes'] }),
  })
}

export function useCliente(id: string | undefined) {
  return useQuery({
    queryKey: ['clientes', id],
    queryFn: () => apiGet<Cliente>(`/api/clientes/${id}`),
    enabled: !!id,
  })
}
