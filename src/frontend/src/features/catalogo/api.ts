import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { apiDelete, apiGet, apiPatch, apiPost } from '@/lib/http'
import type { Barbeiro, PlanoAssinatura, Servico } from '@/types/domain'

export function useBarbeiros() {
  return useQuery({ queryKey: ['barbeiros'], queryFn: () => apiGet<Barbeiro[]>('/api/barbeiros') })
}

/** Envia (data URL já reduzida) ou remove a foto do profissional. */
export function useFotoBarbeiro(barbeiroId: string) {
  const qc = useQueryClient()
  const atualizar = () => qc.invalidateQueries({ queryKey: ['barbeiros'] })
  const enviar = useMutation({
    mutationFn: (imagem: string) => apiPost<{ fotoUrl: string | null; fotoPropria: boolean }>(`/api/barbeiros/${barbeiroId}/foto`, { imagem }),
    onSuccess: atualizar,
    meta: { erroTratado: true },
  })
  const remover = useMutation({
    mutationFn: () => apiDelete(`/api/barbeiros/${barbeiroId}/foto`),
    onSuccess: atualizar,
    meta: { erroTratado: true },
  })
  return { enviar, remover }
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
  intervaloInicioMin?: number | null
  intervaloFimMin?: number | null
  fimMin: number
  ativo?: boolean
  /** Só na criação: também cria o login (perfil barbeiro) e envia o convite. */
  criarAcesso?: boolean
  /** E-mail de acesso — obrigatório quando `criarAcesso` é true. */
  email?: string
}

export function useCreateBarbeiro() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (payload: BarbeiroPayload) => apiPost<Barbeiro>('/api/barbeiros', payload),
    // onSettled (não só onSuccess): se o backend recusa por limite do plano
    // (max_barbers) ou concorrência, a lista/uso precisa ser refeita para
    // refletir o estado real — sem barbeiro fantasma.
    onSettled: (_data, _err, variables) => {
      qc.invalidateQueries({ queryKey: ['barbeiros'] })
      // Criar acesso também cria um usuário — reflete na tela de Usuários.
      if (variables?.criarAcesso) qc.invalidateQueries({ queryKey: ['usuarios'] })
    },
  })
}

export function useUpdateBarbeiro() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: ({ id, patch }: { id: string; patch: BarbeiroPayload }) =>
      apiPatch<Barbeiro>(`/api/barbeiros/${id}`, patch),
    // Reativar um barbeiro quando o plano está no limite também é recusado pelo
    // backend — reatualiza a lista nesse caso.
    onSettled: () => qc.invalidateQueries({ queryKey: ['barbeiros'] }),
  })
}

export function useServicos() {
  return useQuery({ queryKey: ['servicos'], queryFn: () => apiGet<Servico[]>('/api/servicos') })
}

/** Ids dos serviços mais agendados (90 dias), do mais para o menos usado. */
export function useServicosMaisUsados() {
  return useQuery({
    queryKey: ['servicos', 'mais-usados'],
    queryFn: () => apiGet<{ ids: string[] }>('/api/servicos/mais-usados?limite=20'),
    select: (r) => r.ids,
    staleTime: 5 * 60_000,
  })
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

/** Exclusão lógica: o serviço some do sistema, mas o histórico é preservado. */
export function useDeleteServico() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (id: string) => apiDelete(`/api/servicos/${id}`),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['servicos'] }),
  })
}

export function usePlanos() {
  return useQuery({ queryKey: ['planos'], queryFn: () => apiGet<PlanoAssinatura[]>('/api/planos') })
}
