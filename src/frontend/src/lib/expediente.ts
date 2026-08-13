import type { Barbearia, Barbeiro } from '@/types/domain'

/** 0 = domingo … 6 = sábado, igual ao Date#getDay() e ao Carbon::dayOfWeek. */
export const DIAS_CURTOS = ['Dom', 'Seg', 'Ter', 'Qua', 'Qui', 'Sex', 'Sáb']
export const DIAS_LONGOS = [
  'Domingo',
  'Segunda',
  'Terça',
  'Quarta',
  'Quinta',
  'Sexta',
  'Sábado',
]

/** Ex.: 540 → "9h"; 1170 → "19h30". */
export function formatarMinutos(minutos: number): string {
  const h = Math.floor(minutos / 60)
  const m = minutos % 60
  return m === 0 ? `${h}h` : `${h}h${String(m).padStart(2, '0')}`
}

/** Dia da semana de uma data ISO (yyyy-MM-dd), sem cair em fuso horário. */
export function diaDaSemanaISO(iso: string): number {
  return new Date(`${iso}T00:00:00`).getDay()
}

/**
 * Espelha Expediente::rotuloEscala do backend — usado só para pré-visualizar o
 * rótulo enquanto o usuário edita a escala. O valor gravado vem sempre do
 * backend, que é a fonte da verdade.
 */
export function rotuloEscala(dias: number[], inicioMin: number, fimMin: number): string {
  const faixa = `${formatarMinutos(inicioMin)}–${formatarMinutos(fimMin)}`
  const ordenados = [...new Set(dias.filter((d) => d >= 0 && d <= 6))].sort((a, b) => a - b)

  if (ordenados.length === 0) return `Sem escala definida, ${faixa}`

  const sequencia = sequenciaCircular(ordenados)
  if (sequencia && ordenados.length >= 3) {
    return `${DIAS_CURTOS[sequencia[0]]}–${DIAS_CURTOS[sequencia[1]]}, ${faixa}`
  }

  return `${ordenados.map((d) => DIAS_CURTOS[d]).join(' · ')}, ${faixa}`
}

/** Bloco contínuo na semana circular ("Qua–Dom" conta) → [primeiro, último]. */
function sequenciaCircular(dias: number[]): [number, number] | null {
  const conjunto = new Set(dias)
  const total = dias.length

  for (const inicio of dias) {
    if (conjunto.has((inicio + 6) % 7)) continue // não é o começo do bloco

    let passos = 0
    while (passos < total && conjunto.has((inicio + passos) % 7)) passos++
    if (passos === total) return [inicio, (inicio + total - 1) % 7]
  }

  return total === 7 ? [0, 6] : null
}

/**
 * Janela em que dá para atender num dia: interseção entre o funcionamento da
 * barbearia e a escala do barbeiro. `null` = não atende nesse dia.
 *
 * Mesma regra do AgendamentoController::assertDentroDoExpediente — é o que
 * evita a UI oferecer um horário que a API vai recusar.
 */
export function janelaDoDia(
  diaSemana: number,
  barbearia: Barbearia | undefined,
  barbeiro?: Barbeiro,
): { inicioMin: number; fimMin: number } | null {
  const funcionamento = barbearia?.horarios?.[diaSemana]
  if (!funcionamento?.aberto) return null

  if (!barbeiro) return { inicioMin: funcionamento.inicioMin, fimMin: funcionamento.fimMin }

  if (!barbeiro.diasTrabalho?.includes(diaSemana)) return null

  const inicioMin = Math.max(funcionamento.inicioMin, barbeiro.inicioMin)
  const fimMin = Math.min(funcionamento.fimMin, barbeiro.fimMin)

  return fimMin > inicioMin ? { inicioMin, fimMin } : null
}

/** Slots de 30 em 30 dentro da janela, respeitando a duração do serviço. */
export function slotsDaJanela(
  janela: { inicioMin: number; fimMin: number } | null,
  duracaoMin = 30,
  passoMin = 30,
): string[] {
  if (!janela) return []

  const slots: string[] = []
  for (let m = janela.inicioMin; m + duracaoMin <= janela.fimMin; m += passoMin) {
    slots.push(`${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`)
  }
  return slots
}
