import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { apiDelete, apiGet, apiPatch, apiPost } from '@/lib/http'
import type { CategoriaDespesa, FormaDespesa } from './categorias'

export type SituacaoDespesa = 'paga' | 'a_pagar' | 'atrasada'

export interface Despesa {
  id: string
  /** yyyy-MM-dd: o dia em que vence ou foi paga. */
  data: string
  descricao: string
  categoria: CategoriaDespesa
  valor: number
  forma: FormaDespesa | null
  paga: boolean
  situacao: SituacaoDespesa
  observacao: string | null
  /** Lançada a partir de uma despesa fixa. */
  fixaId: string | null
}

export interface DespesaFixa {
  id: string
  descricao: string
  categoria: CategoriaDespesa
  valor: number
  /** Dia do mês (1 a 31; em mês mais curto, o último dia). */
  dia: number
  forma: FormaDespesa | null
  ativa: boolean
  /** Lançamento dela no mês consultado (null = ainda não lançada). */
  lancadaId?: string | null
}

export interface DespesasDoMes {
  mes: string
  hoje: string
  despesas: Despesa[]
  fixas: DespesaFixa[]
  totais: {
    total: number
    pagas: number
    aPagar: { quantidade: number; valor: number }
    atrasadas: { quantidade: number; valor: number }
    porCategoria: { categoria: CategoriaDespesa; valor: number; quantidade: number }[]
  }
  anterior: { mes: string; total: number }
}

export interface DespesaPayload {
  data: string
  descricao: string
  categoria: CategoriaDespesa
  valor: number
  forma: FormaDespesa | null
  paga: boolean
  observacao: string | null
  repetirTodoMes?: boolean
}

export type DespesaFixaPayload = Pick<DespesaFixa, 'descricao' | 'categoria' | 'valor' | 'dia' | 'forma'> & { ativa?: boolean; lancarNoMes?: string | null }

export function useDespesas(mes: string) {
  return useQuery({
    queryKey: ['despesas', mes],
    queryFn: () => apiGet<DespesasDoMes>(`/api/despesas?mes=${mes}`),
    placeholderData: keepPreviousData,
  })
}

/** Toda mudança atualiza a lista e o lucro em Relatórios. */
function useInvalidar() {
  const qc = useQueryClient()
  return () => {
    qc.invalidateQueries({ queryKey: ['despesas'] })
    qc.invalidateQueries({ queryKey: ['relatorios-painel', 'faturamento'] })
  }
}

export function useCriarDespesa() {
  const invalidar = useInvalidar()
  return useMutation({ mutationFn: (p: DespesaPayload) => apiPost<Despesa>('/api/despesas', p), onSuccess: invalidar })
}

export function useAtualizarDespesa() {
  const invalidar = useInvalidar()
  return useMutation({
    mutationFn: ({ id, patch }: { id: string; patch: Partial<DespesaPayload> }) => apiPatch<Despesa>(`/api/despesas/${id}`, patch),
    onSuccess: invalidar,
  })
}

export function useExcluirDespesa() {
  const invalidar = useInvalidar()
  return useMutation({ mutationFn: (id: string) => apiDelete(`/api/despesas/${id}`), onSuccess: invalidar })
}

export function useCriarFixa() {
  const invalidar = useInvalidar()
  return useMutation({ mutationFn: (p: DespesaFixaPayload) => apiPost<DespesaFixa>('/api/despesas/fixas', p), onSuccess: invalidar })
}

export function useAtualizarFixa() {
  const invalidar = useInvalidar()
  return useMutation({
    mutationFn: ({ id, patch }: { id: string; patch: Partial<DespesaFixaPayload> }) => apiPatch<DespesaFixa>(`/api/despesas/fixas/${id}`, patch),
    onSuccess: invalidar,
  })
}

export function useExcluirFixa() {
  const invalidar = useInvalidar()
  return useMutation({ mutationFn: (id: string) => apiDelete(`/api/despesas/fixas/${id}`), onSuccess: invalidar })
}

export function useLancarFixas() {
  const invalidar = useInvalidar()
  return useMutation({
    mutationFn: (p: { mes: string; ids?: string[] }) => apiPost<{ mes: string; lancadas: number }>('/api/despesas/fixas/lancar', p),
    onSuccess: invalidar,
  })
}
