import { describe, expect, it } from 'vitest'
import type { Barbearia, HorarioFuncionamento } from '@/types/domain'
import { gerarDiasDisponiveis } from './days'

// Aberta de terça a sábado, 8h–18h (domingo = 0).
const horarios: HorarioFuncionamento[] = [0, 1, 2, 3, 4, 5, 6].map((d) => ({
  aberto: d >= 2, inicioMin: 480, fimMin: 1080,
})) as HorarioFuncionamento[]

function barbearia(regras: Partial<NonNullable<Barbearia['regras']>> = {}): Barbearia {
  return { nome: 'AW CODE', horarios, regras: { allowNoPreference: true, allowReschedule: true, allowCancellation: true, cancellationLimitHours: 2, cancelamentoTardio: 'bloquear', whatsappAtivo: false, ...regras } } as Barbearia
}

// Sábado, 10/10/2026, 9h.
const AGORA = new Date(2026, 9, 10, 9, 0)

describe('dias oferecidos no agendamento', () => {
  it('cobre a janela configurada inteira, não só os próximos 6 dias', () => {
    const dias = gerarDiasDisponiveis(barbearia({ maxAdvanceDays: 60 }), undefined, 30, AGORA)
    expect(dias[0].key).toBe('2026-10-10')
    // Último dia aceito pelo backend: hoje + 60 = 09/12 (quarta).
    expect(dias[dias.length - 1].key).toBe('2026-12-09')
    expect(dias.length).toBeGreaterThan(40)
    expect(dias.some((d) => d.key === '2026-10-12')).toBe(false) // segunda: fechada
    expect(dias.map((d) => d.mes)).toEqual(expect.arrayContaining(['out', 'nov', 'dez']))
  })

  it('janela curta corta no limite', () => {
    const dias = gerarDiasDisponiveis(barbearia({ maxAdvanceDays: 3 }), undefined, 30, AGORA)
    expect(dias.map((d) => d.key)).toEqual(['2026-10-10', '2026-10-13'])
  })

  it('hoje respeita a antecedência mínima: sem horário restante, hoje some', () => {
    const tarde = new Date(2026, 9, 10, 16, 0)
    expect(gerarDiasDisponiveis(barbearia({ maxAdvanceDays: 7 }), undefined, 30, tarde)[0].key).toBe('2026-10-10')
    expect(gerarDiasDisponiveis(barbearia({ maxAdvanceDays: 7, minAdvanceMinutes: 120 }), undefined, 30, tarde)[0].key).toBe('2026-10-13')
  })
})
