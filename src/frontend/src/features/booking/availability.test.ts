import { describe, expect, it } from 'vitest'
import { calcularSlots } from './availability'
import type { Agendamento } from '@/types/domain'

function agendamento(overrides: Partial<Agendamento>): Agendamento {
  return {
    id: 'ag1',
    clienteId: 'c1',
    clienteNome: 'Cliente Teste',
    servicoId: 's1',
    servicoNome: 'Corte Clássico',
    barbeiroId: 'b1',
    data: '2026-07-07',
    inicioMin: 540,
    duracaoMin: 45,
    status: 'agendado',
    pago: false,
    assinante: false,
    ...overrides,
  }
}

describe('calcularSlots', () => {
  it('treats every slot as available when no barber is chosen yet', () => {
    const slots = calcularSlots(undefined, [agendamento({})])
    expect(slots.every((s) => !s.ocupado)).toBe(true)
  })

  it('treats every slot as available for "qualquer disponível"', () => {
    const slots = calcularSlots('any', [agendamento({})])
    expect(slots.every((s) => !s.ocupado)).toBe(true)
  })

  it('marks slots overlapping an existing appointment for that barber as busy', () => {
    const slots = calcularSlots('b1', [agendamento({ barbeiroId: 'b1', inicioMin: 540, duracaoMin: 45 })])
    const ocupado = slots.filter((s) => s.ocupado).map((s) => s.hora)
    expect(ocupado).toContain('09:00')
    expect(ocupado).not.toContain('09:45')
  })

  it('does not block another barber sharing the same time', () => {
    const slots = calcularSlots('b2', [agendamento({ barbeiroId: 'b1', inicioMin: 540, duracaoMin: 45 })])
    expect(slots.find((s) => s.hora === '09:00')?.ocupado).toBe(false)
  })
})
