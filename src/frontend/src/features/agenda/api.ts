import { useMutation, useQueries, useQuery, useQueryClient } from '@tanstack/react-query'
import { apiDelete, apiGet, apiPatch, apiPost } from '@/lib/http'
import type { Agendamento } from '@/types/domain'

export interface AppointmentRescheduleHistoryItem {
  id: string
  actorType: 'cliente' | 'equipe' | 'sistema'
  actorName: string | null
  from: { data: string; inicioMin: number; duracaoMin: number }
  to: { data: string; inicioMin: number; duracaoMin: number }
  createdAt: string | null
}

export function useAgendamentos(data: string, enabled = true) {
  return useQuery({
    queryKey: ['agendamentos', data],
    queryFn: () => apiGet<Agendamento[]>(`/api/agendamentos?data=${data}`),
    enabled,
  })
}

/**
 * Horários livres calculados no servidor (expediente, intervalo do
 * profissional, folgas/feriados, agendamentos e antecedência). A chave começa
 * com 'agendamentos' para as mutações da agenda e das folgas invalidarem.
 */
export function useDisponibilidade(barbeiroId: string | undefined, data: string, duracaoMin: number, agendamentoId?: string) {
  return useQuery({
    queryKey: ['agendamentos', 'disponibilidade', barbeiroId, data, duracaoMin, agendamentoId],
    queryFn: () =>
      apiGet<{ slots: { inicioMin: number; hora: string }[] }>(
        `/api/agendamentos/disponibilidade?barbeiroId=${encodeURIComponent(barbeiroId ?? 'any')}&data=${data}&duracaoMin=${duracaoMin}${agendamentoId ? `&agendamentoId=${encodeURIComponent(agendamentoId)}` : ''}`,
      ),
    enabled: !!barbeiroId && !!data,
  })
}

// Histórico completo de um cliente (todas as datas). A chave começa com
// 'agendamentos' para que as mutações da agenda invalidem também esta lista.
export function useAgendamentosDoCliente(
  clienteId: string | undefined,
  opts?: { refetchInterval?: number | false },
) {
  return useQuery({
    queryKey: ['agendamentos', 'cliente', clienteId],
    queryFn: () => apiGet<Agendamento[]>(`/api/agendamentos?clienteId=${clienteId}`),
    enabled: !!clienteId,
    // Polling opcional (leitura) — usado na tela de PIX para detectar a
    // confirmação vinda do backend/webhook sem que o front marque "pago".
    refetchInterval: opts?.refetchInterval,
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

/** Na criação, os adicionais vão só pelos ids; o backend monta o snapshot. */
export type NovoAgendamento = Omit<Partial<Agendamento>, 'servicosAdicionais'> & { servicosAdicionais?: string[] }

export function useCreateAgendamento() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (payload: NovoAgendamento) => apiPost<Agendamento>('/api/agendamentos', payload),
    // onSettled (e não só onSuccess): num conflito de concorrência (horário que
    // acabou de ser ocupado → 409/422) a disponibilidade precisa ser refeita para
    // o slot aparecer como ocupado. Invalida tanto no sucesso quanto no erro.
    onSettled: () => {
      qc.invalidateQueries({ queryKey: ['agendamentos'] })
      qc.invalidateQueries({ queryKey: ['membership-benefit'] })
      qc.invalidateQueries({ queryKey: ['rede', 'vinculo'] })
    },
  })
}

export function useUpdateAgendamento(options?: {erroTratado?: boolean}) {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: ({ id, patch }: { id: string; patch: Partial<Agendamento> }) =>
      apiPatch<Agendamento>(`/api/agendamentos/${id}`, patch),
    // onSettled: cancelar/remarcar/editar que o backend recusa (403/422 por
    // regra do tenant, ou conflito de concorrência) re-sincroniza a agenda —
    // sem alteração local fantasma (não há update otimista).
    onSettled: () => {
      qc.invalidateQueries({ queryKey: ['agendamentos'] })
      qc.invalidateQueries({ queryKey: ['membership-benefit'] })
      qc.invalidateQueries({ queryKey: ['rede', 'vinculo'] })
    },
    meta: options?.erroTratado ? {erroTratado: true} : undefined,
  })
}

/** Trilha interna das remarcações; endpoint disponível somente para a equipe. */
export function useAppointmentRescheduleHistory(id: string | undefined) {
  return useQuery({
    queryKey: ['agendamentos', id, 'reagendamentos'],
    queryFn: () => apiGet<AppointmentRescheduleHistoryItem[]>(`/api/agendamentos/${id}/reagendamentos`),
    enabled: !!id,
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
