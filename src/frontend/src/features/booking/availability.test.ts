import { describe, expect, it } from 'vitest'
import { calcularSlots, calcularSlotsQualquer } from './availability'
import type { Agendamento, Barbearia, Barbeiro } from '@/types/domain'

/** Janela típica de um dia útil: 9h–19h. */
const JANELA = { inicioMin: 540, fimMin: 1140 }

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
    const slots = calcularSlots(undefined, [agendamento({})], JANELA)
    expect(slots.every((s) => !s.ocupado)).toBe(true)
  })

  it('treats every slot as available for "qualquer disponível"', () => {
    const slots = calcularSlots('any', [agendamento({})], JANELA)
    expect(slots.every((s) => !s.ocupado)).toBe(true)
  })

  it('marks slots overlapping an existing appointment for that barber as busy', () => {
    const slots = calcularSlots('b1', [agendamento({ barbeiroId: 'b1', inicioMin: 540, duracaoMin: 45 })], JANELA)
    const ocupado = slots.filter((s) => s.ocupado).map((s) => s.hora)
    expect(ocupado).toContain('09:00')
    expect(ocupado).not.toContain('10:00')
  })

  it('does not block another barber sharing the same time', () => {
    const slots = calcularSlots('b2', [agendamento({ barbeiroId: 'b1', inicioMin: 540, duracaoMin: 45 })], JANELA)
    expect(slots.find((s) => s.hora === '09:00')?.ocupado).toBe(false)
  })

  // Espelha o assertSemConflito do backend: esses dois devolvem a vaga.
  it('frees the slot of a cancelled appointment', () => {
    const slots = calcularSlots('b1', [agendamento({ barbeiroId: 'b1', inicioMin: 540, status: 'cancelado' })], JANELA)
    expect(slots.find((s) => s.hora === '09:00')?.ocupado).toBe(false)
  })

  it('frees the slot of a no-show', () => {
    const slots = calcularSlots('b1', [agendamento({ barbeiroId: 'b1', inicioMin: 540, status: 'noshow' })], JANELA)
    expect(slots.find((s) => s.hora === '09:00')?.ocupado).toBe(false)
  })

  // A grade sai da janela — é isto que impede oferecer horário fora da escala.
  it('não gera nenhum slot quando não se atende no dia', () => {
    expect(calcularSlots('b1', [], null)).toEqual([])
  })

  it('limita os slots à janela informada', () => {
    const slots = calcularSlots('b1', [], JANELA).map((s) => s.hora)
    expect(slots[0]).toBe('09:00')
    expect(slots).not.toContain('08:00')
    expect(slots).not.toContain('19:00')
  })

  it('não oferece horário em que o serviço não caberia antes do fim', () => {
    // Serviço de 60min numa janela que termina 19h → último início é 18h.
    const slots = calcularSlots('b1', [], JANELA, 60).map((s) => s.hora)
    expect(slots.at(-1)).toBe('18:00')
  })

  it('considera a duração do serviço ao detectar sobreposição', () => {
    // Agendamento 10h–10h45; um serviço de 60min às 9h30 invadiria ele.
    const slots = calcularSlots('b1', [agendamento({ inicioMin: 600, duracaoMin: 45 })], JANELA, 60)
    expect(slots.find((s) => s.hora === '09:30')?.ocupado).toBe(true)
  })
})

const barbearia: Barbearia = {
  id: 'x',
  nome: 'Teste',
  horarios: Array.from({ length: 7 }, () => ({ aberto: true, inicioMin: 540, fimMin: 1140 })),
}

function barbeiro(overrides: Partial<Barbeiro>): Barbeiro {
  return {
    id: 'b1', nome: 'Barbeiro', iniciais: 'B', cor: '#000', especialidades: '', notaMedia: 0,
    avaliacoes: 0, horario: '', diasTrabalho: [0, 1, 2, 3, 4, 5, 6], inicioMin: 540, fimMin: 1140,
    ativo: true, ...overrides,
  }
}

describe('calcularSlotsQualquer (sem preferência)', () => {
  const QUA = 3

  it('mostra o horário livre se ALGUM barbeiro está livre', () => {
    const ags = [agendamento({ barbeiroId: 'b1', inicioMin: 540, duracaoMin: 45 })] // b1 ocupado 09:00
    const slots = calcularSlotsQualquer([barbeiro({ id: 'b1' }), barbeiro({ id: 'b2' })], ags, barbearia, QUA)
    expect(slots.find((s) => s.hora === '09:00')?.ocupado).toBe(false) // b2 está livre
  })

  it('marca ocupado quando o único que atende no dia está ocupado', () => {
    const b1 = barbeiro({ id: 'b1', diasTrabalho: [QUA] })
    const b2 = barbeiro({ id: 'b2', diasTrabalho: [4] }) // não trabalha quarta
    const ags = [agendamento({ barbeiroId: 'b1', inicioMin: 540, duracaoMin: 45 })]
    const slots = calcularSlotsQualquer([b1, b2], ags, barbearia, QUA)
    expect(slots.find((s) => s.hora === '09:00')?.ocupado).toBe(true)
  })

  it('ignora barbeiro inativo', () => {
    const slots = calcularSlotsQualquer([barbeiro({ id: 'b1', ativo: false })], [], barbearia, QUA)
    expect(slots).toEqual([])
  })
})
