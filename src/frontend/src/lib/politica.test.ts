import { describe, expect, it } from 'vitest'
import type { RegrasBarbearia } from '@/types/domain'
import { avisoCancelamento, confirmacaoCancelamento, resumoCancelamento } from './politica'
import { situacaoPagamento } from './pagamento'

const regras = (over: Partial<RegrasBarbearia> = {}): RegrasBarbearia => ({
  allowNoPreference: true, allowReschedule: true, allowCancellation: true,
  cancellationLimitHours: 24, cancelamentoTardio: 'bloquear', whatsappAtivo: false, ...over,
})

// Agora: 10/07 às 10h. Horário a 3h (dentro das 24h) e a 3 dias.
const AGORA = new Date(2026, 6, 10, 10, 0)
const perto = { data: '2026-07-10', inicioMin: 13 * 60, pago: false, formaPagamento: 'local' as const }
const longe = { data: '2026-07-13', inicioMin: 13 * 60, pago: false, formaPagamento: 'local' as const }

describe('textos de cancelamento a partir das regras', () => {
  it('resume o prazo real e o que acontece depois dele', () => {
    expect(resumoCancelamento(regras())).toBe('Cancele pelo app até 24h antes; depois disso, só a barbearia cancela.')
    expect(resumoCancelamento(regras({ cancelamentoTardio: 'reter_sinal' }))).toMatch(/valor pago não é devolvido/)
    expect(resumoCancelamento(regras({ cancellationLimitHours: 0 }))).toMatch(/até a hora do atendimento/)
    expect(resumoCancelamento(regras({ allowCancellation: false }))).toBe('Para cancelar, fale com a barbearia.')
  })

  it('no prazo: estorno para pagamento online, crédito para pagamento na barbearia', () => {
    expect(avisoCancelamento({ ...longe, pago: true, formaPagamento: 'pix' }, regras(), AGORA)).toMatch(/estorno será solicitado/)
    expect(avisoCancelamento({ ...longe, pago: true, formaPagamento: 'pix' }, regras(), AGORA)).toMatch(/conclusão depende da confirmação do provedor/)
    expect(avisoCancelamento({ ...longe, pago: true, formaPagamento: 'dinheiro' }, regras(), AGORA)).toMatch(/crédito/)
    expect(avisoCancelamento(longe, regras(), AGORA)).toBe('Nada foi cobrado: o horário só será liberado.')
    expect(confirmacaoCancelamento({ ...longe, pago: true, formaPagamento: 'cartao' }, regras(), AGORA)).toMatch(/estorno foi solicitado/)
    expect(confirmacaoCancelamento({ ...longe, pago: true, formaPagamento: 'cartao' }, regras(), AGORA)).toMatch(/conclusão depende da confirmação do provedor/)
  })

  it('fora do prazo: avisa que não cancela ou que o sinal fica retido', () => {
    expect(avisoCancelamento(perto, regras(), AGORA)).toMatch(/não é mais possível/)
    const pago = { ...perto, pago: true, formaPagamento: 'pix' as const }
    expect(avisoCancelamento(pago, regras({ cancelamentoTardio: 'reter_sinal' }), AGORA)).toMatch(/não é devolvido/)
    expect(confirmacaoCancelamento(pago, regras({ cancelamentoTardio: 'reter_sinal' }), AGORA)).toMatch(/fica com a barbearia/)
  })
})

describe('situação do pagamento', () => {
  it('mostra a forma real em vez de sempre "PIX"', () => {
    expect(situacaoPagamento({ assinante: false, pago: true, formaPagamento: 'cartao', status: 'confirmado' })).toBe('Pago — Cartão')
    expect(situacaoPagamento({ assinante: false, pago: true, formaPagamento: 'dinheiro', status: 'concluido' })).toBe('Pago — Dinheiro')
    expect(situacaoPagamento({ assinante: false, pago: false, formaPagamento: 'pix', status: 'aguardando_pagamento' })).toBe('Aguardando PIX')
    expect(situacaoPagamento({ assinante: false, pago: false, formaPagamento: 'local', status: 'agendado' })).toBe('A cobrar na comanda')
    expect(situacaoPagamento({ assinante: true, pago: false, formaPagamento: 'plano', status: 'confirmado' })).toMatch(/plano/)
  })
})
