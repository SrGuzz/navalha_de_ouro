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
