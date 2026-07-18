import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { apiGet, apiPatch, apiPost } from '@/lib/http'
import type { Assinante, PlanoAssinatura } from '@/types/domain'

export function useAssinantes() {
  return useQuery({ queryKey: ['assinantes'], queryFn: () => apiGet<Assinante[]>('/api/assinantes') })
}

export function useUpdateAssinante() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: ({ id, patch }: { id: string; patch: Partial<Assinante> }) =>
      apiPatch<Assinante>(`/api/assinantes/${id}`, patch),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['assinantes'] }),
  })
}

export function useCreatePlano() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (payload: Partial<PlanoAssinatura>) => apiPost<PlanoAssinatura>('/api/planos', payload),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['planos'] }),
  })
}

export function useUpdatePlano() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: ({ id, patch }: { id: string; patch: Partial<PlanoAssinatura> }) =>
      apiPatch<PlanoAssinatura>(`/api/planos/${id}`, patch),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['planos'] }),
  })
}
