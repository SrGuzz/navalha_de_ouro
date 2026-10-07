import type { CardInput } from './api'

export const CARTAO_VAZIO: CardInput = { number: '', holderName: '', expiryMonth: '', expiryYear: '', ccv: '' }

export function errosDoCartao(c: CardInput): Partial<Record<keyof CardInput, string>> {
  const e: Partial<Record<keyof CardInput, string>> = {}
  const num = c.number.replace(/\D/g, '')
  if (num.length < 13) e.number = 'Número do cartão incompleto.'
  if (c.holderName.trim().length < 3) e.holderName = 'Nome como está no cartão.'
  const mes = Number(c.expiryMonth)
  if (!(mes >= 1 && mes <= 12)) e.expiryMonth = 'Mês inválido.'
  const ano = Number(c.expiryYear.length === 2 ? `20${c.expiryYear}` : c.expiryYear)
  const agora = new Date()
  if (!ano || ano < agora.getFullYear() || (ano === agora.getFullYear() && mes < agora.getMonth() + 1)) e.expiryYear = 'Validade vencida ou inválida.'
  if (!/^\d{3,4}$/.test(c.ccv)) e.ccv = 'CVV inválido.'
  return e
}
