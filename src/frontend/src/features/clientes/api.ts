import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { apiDelete, apiGet, apiPatch, apiPost } from '@/lib/http'
import type { Cliente } from '@/types/domain'

/** Nota interna do cliente (só a equipe vê; a privada, só quem escreveu). */
export interface NotaCliente {
  id: string
  texto: string
  privada: boolean
  autor: string
  /** Escrita por quem está logado: pode editar e trocar quem vê. */
  minha: boolean
  podeApagar: boolean
  criadaEm: string
  editadaEm: string | null
}

export function useNotasCliente(clienteId: string) {
  return useQuery({ queryKey: ['clientes', clienteId, 'notas'], queryFn: () => apiGet<NotaCliente[]>(`/api/clientes/${clienteId}/notas`) })
}

export function useSalvarNota(clienteId: string) {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: ({ id, ...dados }: { id?: string; texto: string; privada: boolean }) =>
      id
        ? apiPatch<NotaCliente>(`/api/clientes/${clienteId}/notas/${id}`, dados)
        : apiPost<NotaCliente>(`/api/clientes/${clienteId}/notas`, dados),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['clientes', clienteId, 'notas'] }),
  })
}

export function useApagarNota(clienteId: string) {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (id: string) => apiDelete(`/api/clientes/${clienteId}/notas/${id}`),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['clientes', clienteId, 'notas'] }),
  })
}

interface RespostaFoto {
  fotoUrl: string | null
  fotoPropria: boolean
}

/** Envia (data URL já reduzida) ou remove a foto do cliente. */
export function useFotoCliente(clienteId: string) {
  const qc = useQueryClient()
  const atualizar = () => qc.invalidateQueries({ queryKey: ['clientes'] })
  const enviar = useMutation({
    mutationFn: (imagem: string) => apiPost<RespostaFoto>(`/api/clientes/${clienteId}/foto`, { imagem }),
    onSuccess: atualizar,
    meta: { erroTratado: true },
  })
  const remover = useMutation({
    mutationFn: () => apiDelete(`/api/clientes/${clienteId}/foto`),
    onSuccess: atualizar,
    meta: { erroTratado: true },
  })
  return { enviar, remover }
}

export function useClientes() {
  return useQuery({ queryKey: ['clientes'], queryFn: () => apiGet<Cliente[]>('/api/clientes') })
}

/** Clientes cadastrados x limite do plano (null = ilimitado). */
export function useLimiteClientes() {
  return useQuery({
    queryKey: ['clientes', 'limite'],
    queryFn: () => apiGet<{ used: number; limit: number | null }>('/api/clientes-limite'),
  })
}

export function useCreateCliente() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (payload: Partial<Cliente>) => apiPost<Cliente>('/api/clientes', payload),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['clientes'] }),
  })
}

export function useUpdateCliente() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: ({ id, patch }: { id: string; patch: Partial<Cliente> }) => apiPatch<Cliente>(`/api/clientes/${id}`, patch),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['clientes'] }),
  })
}

/** Equipe: bloqueia/desbloqueia o agendamento online do cliente. */
export function useBloqueioCliente() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: ({ id, bloqueado, motivo }: { id: string; bloqueado: boolean; motivo?: string }) =>
      apiPatch<Cliente>(`/api/clientes/${id}/bloqueio`, { bloqueado, motivo }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['clientes'] }),
  })
}

export function useCliente(id: string | undefined) {
  return useQuery({
    queryKey: ['clientes', id],
    queryFn: () => apiGet<Cliente>(`/api/clientes/${id}`),
    enabled: !!id,
  })
}

export interface AjusteCredito {
  operacao: 'adicionar' | 'remover' | null
  valor: number
  saldo: number
  motivo: string | null
  por: string | null
  em: string | null
}

/** Últimos ajustes manuais de crédito (dono e gerente). */
export function useHistoricoCreditos(id: string, enabled = true) {
  return useQuery({
    queryKey: ['clientes', id, 'creditos'],
    queryFn: () => apiGet<AjusteCredito[]>(`/api/clientes/${id}/creditos`),
    enabled: !!id && enabled,
  })
}

/** Adiciona ou remove crédito do cliente, com motivo (dono e gerente). */
export function useAjustarCreditos(id: string) {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (payload: { operacao: 'adicionar' | 'remover'; valor: number; motivo: string }) =>
      apiPost<Cliente>(`/api/clientes/${id}/creditos`, payload),
    onSuccess: (cliente) => {
      qc.setQueryData(['clientes', id], cliente)
      qc.invalidateQueries({ queryKey: ['clientes'] })
    },
    meta: { erroTratado: true },
  })
}
