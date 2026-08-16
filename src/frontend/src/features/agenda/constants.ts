export const HORA_INICIO = 8
export const HORA_FIM = 20
export const PX_POR_MIN = 1.3
// Respiro no topo (e na base) da grade. Sem ele o rótulo das 8:00 (centralizado
// com -translate-y-1/2) e o topo do primeiro card ficavam colados na borda e
// eram cortados pelo overflow-hidden do container.
export const PADDING_TOP = 10

export function topFromMinutes(inicioMin: number): number {
  return (inicioMin - HORA_INICIO * 60) * PX_POR_MIN + PADDING_TOP
}

export function heightFromDuration(duracaoMin: number): number {
  return duracaoMin * PX_POR_MIN
}

export function gridHeight(): number {
  return (HORA_FIM - HORA_INICIO) * 60 * PX_POR_MIN + PADDING_TOP * 2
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

export interface EmFaixa<T> {
  item: T
  /** Índice da coluna (0-based) dentro do grupo de sobreposição. */
  faixa: number
  /** Quantas colunas o grupo ocupa — largura do bloco é 1/faixas. */
  faixas: number
}

interface Intervalo {
  inicioMin: number
  duracaoMin: number
}

/**
 * Divide em colunas lado a lado os agendamentos que se sobrepõem no tempo.
 *
 * Antes a grade assumia que não havia sobreposição (o backend recusa dois
 * agendamentos ativos no mesmo horário do mesmo barbeiro). Isso deixou de valer
 * quando cancelar passou a preservar o registro: o horário volta a ficar livre,
 * então é normal um cancelado e o agendamento que tomou o lugar dele dividirem
 * a mesma faixa horária. Sem isso, um bloco cobriria o outro.
 */
export function distribuirEmFaixas<T extends Intervalo>(itens: T[]): EmFaixa<T>[] {
  const ordenados = [...itens].sort((a, b) => a.inicioMin - b.inicioMin || a.duracaoMin - b.duracaoMin)

  const resultado: EmFaixa<T>[] = []
  let grupo: EmFaixa<T>[] = []
  let fimDasFaixas: number[] = []
  let fimDoGrupo = -Infinity

  function fecharGrupo() {
    const faixas = Math.max(fimDasFaixas.length, 1)
    for (const entrada of grupo) entrada.faixas = faixas
    resultado.push(...grupo)
    grupo = []
    fimDasFaixas = []
  }

  for (const item of ordenados) {
    const fim = item.inicioMin + item.duracaoMin

    // Começou depois do fim de tudo que veio antes → é um grupo novo.
    if (item.inicioMin >= fimDoGrupo) fecharGrupo()

    // Reaproveita a primeira faixa que já vagou; senão, abre mais uma.
    let faixa = fimDasFaixas.findIndex((fimDaFaixa) => fimDaFaixa <= item.inicioMin)
    if (faixa === -1) faixa = fimDasFaixas.length
    fimDasFaixas[faixa] = fim

    grupo.push({ item, faixa, faixas: 1 })
    fimDoGrupo = Math.max(fimDoGrupo, fim)
  }
  fecharGrupo()

  return resultado
}
