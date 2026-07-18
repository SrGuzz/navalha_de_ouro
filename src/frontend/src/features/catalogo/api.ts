import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { apiGet, apiPatch, apiPost } from '@/lib/http'
import type { Barbeiro, PlanoAssinatura, Servico } from '@/types/domain'

export function useBarbeiros() {
  return useQuery({ queryKey: ['barbeiros'], queryFn: () => apiGet<Barbeiro[]>('/api/barbeiros') })
}

export function useServicos() {
  return useQuery({ queryKey: ['servicos'], queryFn: () => apiGet<Servico[]>('/api/servicos') })
}

export function useCreateServico() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (payload: Partial<Servico>) => apiPost<Servico>('/api/servicos', payload),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['servicos'] }),
  })
}

export function useUpdateServico() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: ({ id, patch }: { id: string; patch: Partial<Servico> }) =>
      apiPatch<Servico>(`/api/servicos/${id}`, patch),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['servicos'] }),
  })
}

export function usePlanos() {
  return useQuery({ queryKey: ['planos'], queryFn: () => apiGet<PlanoAssinatura[]>('/api/planos') })
}
