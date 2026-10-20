import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { apiDelete, apiGet, apiPatch, apiPost } from '@/lib/http'
import type { Assinante, CardPayload, CustomerCard, MembershipBenefit, PlanoAssinatura } from '@/types/domain'

export function useAssinantes(options?: { enabled?: boolean }) {
  return useQuery({
    queryKey: ['assinantes'],
    queryFn: () => apiGet<Assinante[]>('/api/assinantes'),
    enabled: options?.enabled,
  })
}

/**
 * Assinatura que vale para o cliente: quem trocou de plano tem a antiga
 * (cancelada) e a nova na lista — a ativa vem antes da inadimplente, e a
 * cancelada só quando não há outra (ainda vale até o fim do período pago).
 */
export function assinaturaVigente(assinaturas: Assinante[], clienteId?: string | null): Assinante | undefined {
  const ordem: Record<string, number> = { ativo: 0, inadimplente: 1, cancelado: 2 }
  return assinaturas
    .filter((a) => a.clienteId === clienteId)
    .sort((a, b) => (ordem[a.status] ?? 3) - (ordem[b.status] ?? 3))[0]
}

export function useMembershipBenefit(
  servicoId?: string,
  data?: string,
  clienteId?: string,
  inicioMin?: number,
  barbeiroId?: string,
  duracaoMin?: number,
  agendamentoId?: string,
  adicionais: string[] = [],
) {
  const adicionaisQuery = adicionais.map((id) => `&adicionais[]=${encodeURIComponent(id)}`).join('')
  const clienteQuery = clienteId ? `&clienteId=${encodeURIComponent(clienteId)}` : ''
  const horarioQuery = inicioMin === undefined ? '' : `&inicioMin=${inicioMin}`
  const profissionalQuery = barbeiroId ? `&barbeiroId=${encodeURIComponent(barbeiroId)}` : ''
  const duracaoQuery = duracaoMin === undefined ? '' : `&duracaoMin=${duracaoMin}`
  const agendamentoQuery = agendamentoId ? `&agendamentoId=${encodeURIComponent(agendamentoId)}` : ''
  return useQuery({
    queryKey: ['membership-benefit', servicoId, data, clienteId, inicioMin, barbeiroId, duracaoMin, agendamentoId, ...(adicionais.length ? [adicionais.join(',')] : [])],
    queryFn: () =>
      apiGet<MembershipBenefit>(
        `/api/assinatura/beneficio?servicoId=${encodeURIComponent(servicoId ?? '')}&data=${encodeURIComponent(data ?? '')}${clienteQuery}${horarioQuery}${profissionalQuery}${duracaoQuery}${agendamentoQuery}${adicionaisQuery}`,
      ),
    enabled: !!servicoId && !!data && (clienteId === undefined || !!clienteId),
    // Saldo do plano (local ou de rede) sempre do servidor: revogação, estorno ou
    // fim do ciclo pago não podem sobreviver em cache entre telas.
    staleTime: 0,
    gcTime: 0,
  })
}

export function useUpdateAssinante() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: ({ id, patch }: { id: string; patch: Partial<Assinante> }) =>
      apiPatch<Assinante>(`/api/assinantes/${id}`, patch),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['assinantes'] }),
  })
}

export function useCreateMembership() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (payload: { planoId: string; cardId: string } | ({ planoId: string } & CardPayload)) =>
      apiPost<Assinante>('/api/assinantes', payload),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['assinantes'] })
      qc.invalidateQueries({ queryKey: ['clientes'] })
      qc.invalidateQueries({ queryKey: ['customer-cards'] })
    },
  })
}

export function useCustomerCards() {
  return useQuery({
    queryKey: ['customer-cards'],
    queryFn: () => apiGet<CustomerCard[]>('/api/cartoes'),
  })
}

export function useAddCustomerCard() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (payload: CardPayload) => apiPost<CustomerCard>('/api/cartoes', payload),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['customer-cards'] }),
  })
}

export function useMakeDefaultCard() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (cardId: string) => apiPatch<CustomerCard>(`/api/cartoes/${cardId}/padrao`, {}),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['customer-cards'] }),
  })
}

export function useChangeSubscriptionCard() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: ({ subscriptionId, cardId }: { subscriptionId: string; cardId: string }) =>
      apiPatch<Assinante>(`/api/assinantes/${subscriptionId}/cartao`, {
        cardId,
      }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['assinantes'] })
      qc.invalidateQueries({ queryKey: ['customer-cards'] })
    },
  })
}

export function useRemoveCustomerCard() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (cardId: string) => apiDelete(`/api/cartoes/${cardId}`),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['customer-cards'] }),
  })
}

export function useCancelMembership() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (subscriptionId: string) => apiDelete(`/api/assinantes/${subscriptionId}`),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['assinantes'] })
      qc.invalidateQueries({ queryKey: ['clientes'] })
    },
  })
}

export function useCreatePlano() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (payload: Partial<PlanoAssinatura>) => apiPost<PlanoAssinatura>('/api/planos', payload),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['planos'] }),
  })
}

export function useUpdatePlano() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: ({ id, patch }: { id: string; patch: Partial<PlanoAssinatura> }) =>
      apiPatch<PlanoAssinatura>(`/api/planos/${id}`, patch),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['planos'] }),
  })
}

/** Exclusão lógica; o backend recusa (422) se o plano tiver assinantes ativos. */
export function useDeletePlano() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (id: string) => apiDelete(`/api/planos/${id}`),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['planos'] }),
  })
}
