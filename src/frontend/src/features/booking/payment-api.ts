import { useMutation, useQuery } from '@tanstack/react-query'
import { apiGet, apiPost } from '@/lib/http'
import type { DadosEstorno } from '@/types/domain'

export type PixPaymentStatus = 'pending' | 'paid' | 'failed' | 'cancelled' | 'expired' | 'refunded'

/** Cobrança PIX (cliente → barbearia). Espelha o PaymentResource do backend. */
export interface PixPayment extends DadosEstorno {
  id: string
  agendamentoId: string
  status: PixPaymentStatus
  method: string
  amount: string
  /** Copia-e-cola do PIX. */
  pixPayload: string | null
  /** Imagem do QR em base64 (sem o prefixo `data:`). */
  pixQrCode: string | null
  expiresAt: string | null
  paidAt: string | null
}

/**
 * Cria a cobrança PIX de um agendamento — o BACKEND gera o QR/copia-e-cola
 * (Asaas). O front nunca inventa QR nem marca pago.
 */
export function useCreatePixPayment() {
  return useMutation({
    mutationFn: (agendamentoId: string) =>
      apiPost<PixPayment>(`/api/agendamentos/${agendamentoId}/pagamentos`, {}),
    // Quem usa mostra o erro na própria tela (cobrança PIX / novo agendamento).
    meta: { erroTratado: true },
  })
}

/** Métodos de pagamento online disponíveis na barbearia (e o valor a cobrar). */
export interface MetodosPagamento {
  pix: boolean
  cartao: boolean
  /** Valor que SERÁ cobrado online para o serviço (cheio ou só o sinal). */
  valor?: number | null
  /** Proteção contra faltas: este cliente precisa pagar sinal online? */
  sinalObrigatorio?: boolean
  /** "Pagar na barbearia" está liberado para este cliente? */
  local?: boolean
  /** Cliente bloqueado para agendar online. */
  bloqueado?: boolean
}

export function useMetodosPagamento(servicoId?: string, adicionais: string[] = [], agendamentoId?: string) {
  const extras = adicionais.length ? `&adicionais=${adicionais.map(encodeURIComponent).join(',')}` : ''
  // Com o agendamento (pelo plano): o valor é só a diferença que será cobrada.
  const consulta = agendamentoId
    ? `?agendamento=${encodeURIComponent(agendamentoId)}`
    : servicoId
      ? `?servicoId=${encodeURIComponent(servicoId)}${extras}`
      : ''
  return useQuery({
    queryKey: ['pagamento-metodos', servicoId ?? null, adicionais.join(','), agendamentoId ?? null],
    queryFn: () => apiGet<MetodosPagamento>(`/api/pagamentos/metodos${consulta}`),
  })
}

/**
 * Paga o agendamento À VISTA no cartão com um cartão da carteira do cliente. O
 * backend autoriza no Asaas e confirma; recusa vem como 422 com o motivo (e o
 * horário já foi liberado). Estorno posterior depende da confirmação do provedor.
 */
export function pagarAgendamentoComCartao(agendamentoId: string, cardId: string) {
  return apiPost<PixPayment>(`/api/agendamentos/${agendamentoId}/pagamentos/cartao`, { cardId })
}

/**
 * Consulta o status da cobrança (somente LEITURA). A confirmação de pagamento é
 * do backend/webhook — o front só lê e avança quando vira `paid`.
 */
export function usePixPaymentStatus(paymentId: string | undefined, opts?: { refetchInterval?: number | false }) {
  return useQuery({
    queryKey: ['pix-payment', paymentId],
    queryFn: () => apiGet<PixPayment>(`/api/pagamentos/${paymentId}`),
    enabled: !!paymentId,
    refetchInterval: opts?.refetchInterval,
  })
}
