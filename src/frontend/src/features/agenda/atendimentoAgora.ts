import type { Agendamento } from '@/types/domain'

/** Começa a avisar alguns minutos antes do horário. */
const ANTES_MIN = 10
const STATUS_EM_ABERTO = new Set(['agendado', 'confirmado', 'andamento'])

/** Atendimento do profissional acontecendo agora (ou começando em até 10 min). */
export function atendimentoAgora(agendamentos: Agendamento[], barbeiroId: string, agoraMin: number): Agendamento | null {
  return (
    agendamentos
      .filter(
        (a) =>
          a.barbeiroId === barbeiroId &&
          STATUS_EM_ABERTO.has(a.status) &&
          agoraMin >= a.inicioMin - ANTES_MIN &&
          agoraMin < a.inicioMin + a.duracaoMin,
      )
      .sort((a, b) => a.inicioMin - b.inicioMin)[0] ?? null
  )
}

