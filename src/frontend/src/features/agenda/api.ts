import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { apiDelete, apiGet, apiPatch, apiPost } from '@/lib/http'
import type { Agendamento } from '@/types/domain'

export function useAgendamentos(data: string) {
  return useQuery({
    queryKey: ['agendamentos', data],
    queryFn: () => apiGet<Agendamento[]>(`/api/agendamentos?data=${data}`),
  })
}

export function useCreateAgendamento() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (payload: Partial<Agendamento>) => apiPost<Agendamento>('/api/agendamentos', payload),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['agendamentos'] }),
  })
}

export function useUpdateAgendamento() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: ({ id, patch }: { id: string; patch: Partial<Agendamento> }) =>
      apiPatch<Agendamento>(`/api/agendamentos/${id}`, patch),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['agendamentos'] }),
  })
}

export function useDeleteAgendamento() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (id: string) => apiDelete(`/api/agendamentos/${id}`),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['agendamentos'] }),
  })
}
