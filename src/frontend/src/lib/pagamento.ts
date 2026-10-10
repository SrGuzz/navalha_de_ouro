import type { Agendamento, FormaPagamento } from '@/types/domain'

const FORMAS: Record<string, string> = {
  pix: 'PIX',
  cartao: 'Cartão',
  dinheiro: 'Dinheiro',
  local: 'Na barbearia',
  antecipado: 'PIX (link enviado)',
  plano: 'Plano',
}

/** Nome da forma de pagamento para a tela ("PIX", "Cartão"…). */
export function rotuloFormaPagamento(forma?: FormaPagamento | string | null): string {
  return (forma && FORMAS[forma]) || 'Na barbearia'
}

/** Situação do pagamento de um agendamento, do jeito que a equipe lê. */
export function situacaoPagamento(a: Pick<Agendamento, 'assinante' | 'pago' | 'formaPagamento' | 'status'>): string {
  if (a.assinante) return 'Incluído no plano (assinante)'
  if (a.pago) return `Pago — ${rotuloFormaPagamento(a.formaPagamento)}`
  if (a.status === 'aguardando_pagamento' || a.formaPagamento === 'pix' || a.formaPagamento === 'antecipado') return 'Aguardando PIX'
  return 'A cobrar na comanda'
}
