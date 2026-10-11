import { DIAS_CURTOS, DIAS_LONGOS } from '@/lib/expediente'
import type { HorarioFuncionamento } from '@/types/domain'

/** Horários oferecidos nos campos: 6h às 23h, de 30 em 30 minutos. */
export const OPCOES_HORA = Array.from({ length: 35 }, (_, i) => 360 + i * 30)

/**
 * Opções do campo incluindo o valor atual, mesmo fora da grade padrão (ex.:
 * 24h vindo do banco) — sem isso o campo mostraria outro horário.
 */
export function opcoesDeHora(valorAtual: number): number[] {
  return OPCOES_HORA.includes(valorAtual) ? OPCOES_HORA : [...OPCOES_HORA, valorAtual].sort((a, b) => a - b)
}

/** Mesmos dias, status e horários? (compara o rascunho com o que veio do banco) */
export function horariosIguais(a: HorarioFuncionamento[], b: HorarioFuncionamento[]): boolean {
  return (
    a.length === b.length &&
    a.every((h, i) => h.aberto === b[i].aberto && h.inicioMin === b[i].inicioMin && h.fimMin === b[i].fimMin)
  )
}

/**
 * Erro de cada dia (null = ok). Vale também para dia fechado: o servidor guarda
 * o horário para a reabertura e recusa fechamento antes da abertura.
 */
export function errosDosHorarios(horarios: HorarioFuncionamento[]): (string | null)[] {
  return horarios.map((h) => (h.fimMin <= h.inicioMin ? 'O fechamento deve ser depois da abertura.' : null))
}

/** A semana começando na segunda (para faixas como "Terça a sábado"). */
export const SEMANA_DE_SEGUNDA = [1, 2, 3, 4, 5, 6, 0]

/** "Terça a sábado", "Só domingo", "Ter, Qui e Sáb", "Todos os dias"… */
export function faixaDeDias(abertos: number[]): string {
  const ordem = SEMANA_DE_SEGUNDA.filter((d) => abertos.includes(d))
  if (ordem.length === 0) return 'Nenhum dia'
  if (ordem.length === 7) return 'Todos os dias'
  if (ordem.length === 1) return `Só ${DIAS_LONGOS[ordem[0]].toLowerCase()}`
  const posicoes = ordem.map((d) => SEMANA_DE_SEGUNDA.indexOf(d))
  const seguidos = posicoes.every((p, i) => i === 0 || p === posicoes[i - 1] + 1)
  if (seguidos) return `${DIAS_LONGOS[ordem[0]]} a ${DIAS_LONGOS[ordem[ordem.length - 1]].toLowerCase()}`
  const curtos = ordem.map((d) => DIAS_CURTOS[d])
  return `${curtos.slice(0, -1).join(', ')} e ${curtos[curtos.length - 1]}`
}

/** Dias abertos, minutos de atendimento na semana e a média por dia aberto. */
export function resumoDaSemana(horarios: HorarioFuncionamento[]) {
  const abertos = horarios.flatMap((h, i) => (h.aberto && h.fimMin > h.inicioMin ? [i] : []))
  const minutos = abertos.reduce((total, i) => total + horarios[i].fimMin - horarios[i].inicioMin, 0)
  return {
    abertos,
    minutosNaSemana: minutos,
    mediaPorDia: abertos.length ? Math.round(minutos / abertos.length) : 0,
    faixa: faixaDeDias(abertos),
  }
}

/** Primeiro dia aberto, contando a semana da segunda ao domingo (base para copiar). */
export function primeiroDiaAberto(horarios: HorarioFuncionamento[]): number | null {
  return SEMANA_DE_SEGUNDA.find((d) => horarios[d]?.aberto) ?? null
}

/** Copia o horário de `origem` para `destinos` (que passam a abrir). */
export function copiarHorario(horarios: HorarioFuncionamento[], origem: number, destinos: number[]): HorarioFuncionamento[] {
  const { inicioMin, fimMin } = horarios[origem]
  return horarios.map((h, i) => (i !== origem && destinos.includes(i) ? { aberto: true, inicioMin, fimMin } : h))
}
