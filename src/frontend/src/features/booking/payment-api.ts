import { useMutation, useQuery } from '@tanstack/react-query'
import { apiGet, apiPost } from '@/lib/http'

export type PixPaymentStatus = 'pending' | 'paid' | 'failed' | 'cancelled' | 'expired' | 'refunded'

/** Cobrança PIX (cliente → barbearia). Espelha o PaymentResource do backend. */
export interface PixPayment {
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
  })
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
