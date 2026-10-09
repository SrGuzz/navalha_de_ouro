import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { apiDelete, apiGet, apiPost } from '@/lib/http'
import type { ExcecaoAgenda } from '@/types/domain'

export interface NovaExcecao {
  /** null = barbearia inteira (ex.: feriado). */
  barbeiroId: string | null
  data: string
  /** Último dia do período (férias); vazio = um dia só. */
  ate?: string
  diaInteiro: boolean
  inicioMin?: number
  fimMin?: number
  tipo: ExcecaoAgenda['tipo']
  motivo?: string
}

export interface ExcecaoCriada extends ExcecaoAgenda {
  criadas: ExcecaoAgenda[]
  /** Horários já marcados no período (não são cancelados automaticamente). */
  agendamentosAfetados: number
}

/** Folgas, férias e feriados de hoje em diante (um ano à frente). */
export function useExcecoesAgenda(de: string, ate: string) {
  return useQuery({
    queryKey: ['excecoes-agenda', de, ate],
    queryFn: () => apiGet<ExcecaoAgenda[]>(`/api/schedule-exceptions?de=${de}&ate=${ate}`),
  })
}

export function useCriarExcecao() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (payload: NovaExcecao) => apiPost<ExcecaoCriada>('/api/schedule-exceptions', payload),
    // O formulário de folga mostra o erro no próprio diálogo.
    meta: { erroTratado: true },
    onSettled: () => {
      qc.invalidateQueries({ queryKey: ['excecoes-agenda'] })
      qc.invalidateQueries({ queryKey: ['agendamentos', 'disponibilidade'] })
    },
  })
}

export function useRemoverExcecoes() {
  const qc = useQueryClient()
  return useMutation({
    // Um período (férias) é salvo dia a dia; remover o grupo apaga todos.
    mutationFn: async (ids: string[]) => {
      for (const id of ids) await apiDelete(`/api/schedule-exceptions/${id}`)
    },
    onSettled: () => {
      qc.invalidateQueries({ queryKey: ['excecoes-agenda'] })
      qc.invalidateQueries({ queryKey: ['agendamentos', 'disponibilidade'] })
    },
  })
}
