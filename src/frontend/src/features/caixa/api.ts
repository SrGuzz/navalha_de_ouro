import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { apiDelete, apiGet, apiPatch, apiPost } from '@/lib/http'
import type { Comanda } from '@/types/domain'

export function useComandas() {
  return useQuery({ queryKey: ['comandas'], queryFn: () => apiGet<Comanda[]>('/api/comandas') })
}

export interface AbrirComandaPayload {
  /** Abrir a partir de um agendamento (herda cliente/barbeiro e o serviço). */
  agendamentoId?: string
  /** Ou avulsa: cliente escolhido na hora. */
  clienteId?: string
  barbeiroId?: string
}

export function useCreateComanda() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (payload: AbrirComandaPayload) => apiPost<Comanda>('/api/comandas', payload),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['comandas'] }),
  })
}

export interface AddItemPayload {
  tipo: 'servico' | 'produto'
  servicoId?: string
  produtoId?: string
  quantidade?: number
  observacao?: string
}

export function useAddComandaItem() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: ({ comandaId, item }: { comandaId: string; item: AddItemPayload }) =>
      apiPost<Comanda>(`/api/comandas/${comandaId}/itens`, item),
    // Lançar produto baixa o estoque — reflete na tela de Estoque também.
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['comandas'] })
      qc.invalidateQueries({ queryKey: ['produtos'] })
    },
  })
}

export function useRemoveComandaItem() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: ({ comandaId, itemId }: { comandaId: string; itemId: string }) =>
      apiDelete(`/api/comandas/${comandaId}/itens/${itemId}`),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['comandas'] })
      qc.invalidateQueries({ queryKey: ['produtos'] })
    },
  })
}

export type FormaPagamentoComanda = 'pix' | 'dinheiro' | 'cartao' | 'credito'

export interface PagamentoLinha {
  forma: FormaPagamentoComanda
  valor: number
}

export function usePagarComanda() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: ({ comandaId, pagamentos }: { comandaId: string; pagamentos: PagamentoLinha[] }) =>
      apiPost<Comanda>(`/api/comandas/${comandaId}/pagar`, { pagamentos }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['comandas'] })
      // Créditos podem ter sido debitados do cliente; o caixa recebe o valor.
      qc.invalidateQueries({ queryKey: ['clientes'] })
      qc.invalidateQueries({ queryKey: ['caixa'] })
    },
  })
}

// -- Caixa (sessão do dia) -----------------------------------------------------

export interface CaixaResumo {
  aberto: boolean
  id?: string
  abertoPorNome?: string
  valorInicial?: number
  abertoEm?: string
  totais?: { pix: number; dinheiro: number; cartao: number; credito: number; total: number }
  sangrias?: number
  suprimentos?: number
  dinheiroEsperado?: number
}

export interface FecharCaixaResultado {
  fechado: boolean
  valorEsperado: number
  valorInformado: number
  diferenca: number
}

export function useCaixa() {
  return useQuery({ queryKey: ['caixa'], queryFn: () => apiGet<CaixaResumo>('/api/caixa') })
}

export function useAbrirCaixa() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (valorInicial: number) => apiPost<CaixaResumo>('/api/caixa/abrir', { valorInicial }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['caixa'] }),
  })
}

export function useMovimentoCaixa() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (m: { tipo: 'sangria' | 'suprimento'; valor: number; motivo?: string }) =>
      apiPost<CaixaResumo>('/api/caixa/movimento', m),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['caixa'] }),
  })
}

export function useFecharCaixa() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (payload: { valorInformado: number; observacao?: string }) =>
      apiPost<FecharCaixaResultado>('/api/caixa/fechar', payload),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['caixa'] }),
  })
}

export function useUpdateComanda() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: ({ id, patch }: { id: string; patch: Partial<Comanda> }) =>
      apiPatch<Comanda>(`/api/comandas/${id}`, patch),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['comandas'] }),
  })
}
