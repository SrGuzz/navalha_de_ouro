import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { apiGet, apiPatch, apiPost } from '@/lib/http'
import type { Barbearia, Usuario } from '@/types/domain'

export function useBarbearia() {
  return useQuery({ queryKey: ['barbearia'], queryFn: () => apiGet<Barbearia>('/api/barbearia') })
}

export function useUpdateBarbearia() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (patch: Partial<Barbearia>) => apiPatch<Barbearia>('/api/barbearia', patch),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['barbearia'] }),
  })
}

export interface UsuarioPayload {
  nome: string
  email: string
  perfil: Usuario['perfil']
  barbeiroId?: string | null
  /** Em branco na edição = mantém a senha atual. */
  senha?: string | null
}

export function useUsuarios() {
  return useQuery({ queryKey: ['usuarios'], queryFn: () => apiGet<Usuario[]>('/api/usuarios') })
}

export function useCreateUsuario() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (payload: UsuarioPayload) => apiPost<Usuario>('/api/usuarios', payload),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['usuarios'] }),
  })
}

export function useUpdateUsuario() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: ({ id, patch }: { id: string; patch: UsuarioPayload }) =>
      apiPatch<Usuario>(`/api/usuarios/${id}`, patch),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['usuarios'] }),
  })
}
