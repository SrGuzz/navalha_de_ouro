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

/** Contador do PIX: "14:59" e, acima de uma hora, "1:05:09". */
export function formatarTempoRestante(segundos: number): string {
  const total = Math.max(0, Math.floor(segundos))
  const horas = Math.floor(total / 3600)
  const minutos = Math.floor((total % 3600) / 60)
  const seg = String(total % 60).padStart(2, '0')
  return horas > 0 ? `${horas}:${String(minutos).padStart(2, '0')}:${seg}` : `${minutos}:${seg}`
}
