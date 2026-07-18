export const HORA_INICIO = 8
export const HORA_FIM = 20
export const PX_POR_MIN = 1.3

export function topFromMinutes(inicioMin: number): number {
  return (inicioMin - HORA_INICIO * 60) * PX_POR_MIN
}

export function heightFromDuration(duracaoMin: number): number {
  return duracaoMin * PX_POR_MIN
}

export function gridHeight(): number {
  return (HORA_FIM - HORA_INICIO) * 60 * PX_POR_MIN
}

export function horasMarcadas() {
  const hours: { label: string; top: number }[] = []
  for (let h = HORA_INICIO; h <= HORA_FIM; h++) {
    hours.push({ label: `${h}:00`, top: topFromMinutes(h * 60) })
  }
  return hours
}

export function gerarSlots(): string[] {
  const slots: string[] = []
  for (let m = HORA_INICIO * 60; m <= HORA_FIM * 60 - 30; m += 30) {
    const h = Math.floor(m / 60)
    const mm = m % 60
    slots.push(`${String(h).padStart(2, '0')}:${String(mm).padStart(2, '0')}`)
  }
  return slots
}

export function horaParaMinutos(hora: string): number {
  const [h, m] = hora.split(':').map(Number)
  return h * 60 + m
}
