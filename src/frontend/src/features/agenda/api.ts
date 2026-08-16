import { useMutation, useQueries, useQuery, useQueryClient } from '@tanstack/react-query'
import { apiDelete, apiGet, apiPatch, apiPost } from '@/lib/http'
import type { Agendamento } from '@/types/domain'

export function useAgendamentos(data: string) {
  return useQuery({
    queryKey: ['agendamentos', data],
    queryFn: () => apiGet<Agendamento[]>(`/api/agendamentos?data=${data}`),
  })
}

// Histórico completo de um cliente (todas as datas). A chave começa com
// 'agendamentos' para que as mutações da agenda invalidem também esta lista.
export function useAgendamentosDoCliente(clienteId: string | undefined) {
  return useQuery({
    queryKey: ['agendamentos', 'cliente', clienteId],
    queryFn: () => apiGet<Agendamento[]>(`/api/agendamentos?clienteId=${clienteId}`),
    enabled: !!clienteId,
  })
}

// Visão de semana: uma query por dia, com as MESMAS chaves de cache da visão
// diária — então alternar entre Dia e Semana reaproveita o que já foi buscado.
// `enabled` evita disparar as 7 chamadas enquanto o usuário está na visão Dia.
export function useAgendamentosSemana(diasISO: string[], enabled: boolean) {
  return useQueries({
    queries: diasISO.map((data) => ({
      queryKey: ['agendamentos', data],
      queryFn: () => apiGet<Agendamento[]>(`/api/agendamentos?data=${data}`),
      enabled,
    })),
  })
}

// Visão de mês: um único fetch por intervalo (evita ~35 chamadas diárias).
// A chave começa com 'agendamentos' para que as mutações abaixo — que invalidam
// esse prefixo — também derrubem o cache do mês.
export function useAgendamentosIntervalo(de: string, ate: string, enabled: boolean) {
  return useQuery({
    queryKey: ['agendamentos', 'intervalo', de, ate],
    queryFn: () => apiGet<Agendamento[]>(`/api/agendamentos?de=${de}&ate=${ate}`),
    enabled,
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

// Exclusão definitiva. Cancelar NÃO passa por aqui — vira um PATCH para
// status 'cancelado', para o registro continuar visível na agenda.
export function useDeleteAgendamento() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (id: string) => apiDelete(`/api/agendamentos/${id}`),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['agendamentos'] }),
  })
}
