import { ocupaHorario } from '@/components/shared/StatusPill'
import { janelaDoDia, slotsDaJanela } from '@/lib/expediente'
import { horaParaMinutos } from '@/features/agenda/constants'
import type { Agendamento, Barbearia, Barbeiro } from '@/types/domain'

export interface SlotDisponibilidade {
  hora: string
  ocupado: boolean
}

/**
 * Horários de um dia para um barbeiro.
 *
 * A grade sai da `janela` (interseção entre funcionamento da barbearia e escala
 * do barbeiro — ver janelaDoDia). Fora dela não existe slot: antes a função
 * gerava 8h–20h fixo, o que oferecia horário em dia fechado ou de folga.
 *
 * `janela` nula significa que não se atende nesse dia.
 */
export function calcularSlots(
  barbeiroId: string | undefined,
  agendamentosDoDia: Agendamento[],
  janela: { inicioMin: number; fimMin: number } | null,
  duracaoMin = 30,
  /** Minuto mínimo de início — passe `minutosAgora()` quando o dia for hoje. */
  minInicioMin = 0,
  /** Intervalo entre os horários (Regras › Intervalo entre horários). */
  passoMin = 30,
): SlotDisponibilidade[] {
  const slots = slotsDaJanela(janela, duracaoMin, passoMin, minInicioMin)

  // Sem barbeiro escolhido ("qualquer disponível"), ainda não dá para saber
  // qual agenda consultar — mostramos a janela inteira como livre.
  if (!barbeiroId || barbeiroId === 'any') {
    return slots.map((hora) => ({ hora, ocupado: false }))
  }

  // Só o que de fato segura a agenda: cancelado e no-show devolvem a vaga —
  // mesma regra do assertSemConflito.
  const doBarbeiro = agendamentosDoDia.filter((a) => a.barbeiroId === barbeiroId && ocupaHorario(a.status))

  return slots.map((hora) => {
    const min = horaParaMinutos(hora)
    const fim = min + duracaoMin
    // Sobreposição real: o serviço inteiro precisa caber no vão livre.
    const ocupado = doBarbeiro.some((a) => min < a.inicioMin + a.duracaoMin && a.inicioMin < fim)
    return { hora, ocupado }
  })
}

/**
 * Horários para "qualquer disponível" (sem preferência): união dos barbeiros
 * ativos. Um horário aparece livre se AO MENOS UM barbeiro atende (janela =
 * barbearia ∩ escala do barbeiro) e está livre nele. Antes, o "any" mostrava a
 * janela inteira como livre, oferecendo horários que nenhum barbeiro cobria — e
 * o agendamento caía num barbeiro fixo que podia não trabalhar então.
 */
export function calcularSlotsQualquer(
  barbeiros: Barbeiro[],
  agendamentosDoDia: Agendamento[],
  barbearia: Barbearia | undefined,
  diaSemanaISO: number,
  duracaoMin = 30,
  minInicioMin = 0,
  passoMin = 30,
): SlotDisponibilidade[] {
  const livrePorHora = new Map<string, boolean>()

  for (const b of barbeiros) {
    if (!b.ativo) continue
    const janela = janelaDoDia(diaSemanaISO, barbearia, b)
    for (const s of calcularSlots(b.id, agendamentosDoDia, janela, duracaoMin, minInicioMin, passoMin)) {
      livrePorHora.set(s.hora, (livrePorHora.get(s.hora) ?? false) || !s.ocupado)
    }
  }

  return [...livrePorHora.entries()]
    .map(([hora, livre]) => ({ hora, ocupado: !livre }))
    .sort((a, b) => a.hora.localeCompare(b.hora))
}
