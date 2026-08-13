import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { apiGet, apiPatch, apiPost } from '@/lib/http'
import type { Barbeiro, PlanoAssinatura, Servico } from '@/types/domain'

export function useBarbeiros() {
  return useQuery({ queryKey: ['barbeiros'], queryFn: () => apiGet<Barbeiro[]>('/api/barbeiros') })
}

// Inclui os desligados — só a tela de Equipe usa, para conseguir reativá-los.
// A chave começa com 'barbeiros' para as mutações abaixo invalidarem as duas.
export function useBarbeirosTodos() {
  return useQuery({
    queryKey: ['barbeiros', 'todos'],
    queryFn: () => apiGet<Barbeiro[]>('/api/barbeiros?incluirInativos=1'),
  })
}

export interface BarbeiroPayload {
  nome: string
  iniciais?: string
  cor: string
  especialidades: string
  /** Escala estruturada — o rótulo `horario` é derivado dela pelo backend. */
  diasTrabalho: number[]
  inicioMin: number
  fimMin: number
  ativo?: boolean
}

export function useCreateBarbeiro() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (payload: BarbeiroPayload) => apiPost<Barbeiro>('/api/barbeiros', payload),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['barbeiros'] }),
  })
}

export function useUpdateBarbeiro() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: ({ id, patch }: { id: string; patch: BarbeiroPayload }) =>
      apiPatch<Barbeiro>(`/api/barbeiros/${id}`, patch),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['barbeiros'] }),
  })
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
