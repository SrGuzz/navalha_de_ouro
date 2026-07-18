import { gerarSlots, horaParaMinutos } from '@/features/agenda/constants'
import type { Agendamento } from '@/types/domain'

export interface SlotDisponibilidade {
  hora: string
  ocupado: boolean
}

export function calcularSlots(barbeiroId: string | undefined, agendamentosDoDia: Agendamento[]): SlotDisponibilidade[] {
  const slots = gerarSlots()
  if (!barbeiroId || barbeiroId === 'any') {
    return slots.map((hora) => ({ hora, ocupado: false }))
  }
  const doBarbeiro = agendamentosDoDia.filter((a) => a.barbeiroId === barbeiroId)
  return slots.map((hora) => {
    const min = horaParaMinutos(hora)
    const ocupado = doBarbeiro.some((a) => min >= a.inicioMin && min < a.inicioMin + a.duracaoMin)
    return { hora, ocupado }
  })
}
