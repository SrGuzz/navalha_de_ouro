import { describe, expect, it } from 'vitest'
import {
  OPCOES_HORA,
  copiarHorario,
  errosDosHorarios,
  faixaDeDias,
  horariosIguais,
  opcoesDeHora,
  primeiroDiaAberto,
  resumoDaSemana,
} from './horarios'

const dia = (aberto: boolean, inicioMin: number, fimMin: number) => ({ aberto, inicioMin, fimMin })

describe('regras do formulário de horários', () => {
  it('compara status e horários de cada dia', () => {
    const a = [dia(true, 480, 1200), dia(false, 480, 1200)]
    expect(horariosIguais(a, [dia(true, 480, 1200), dia(false, 480, 1200)])).toBe(true)
    expect(horariosIguais(a, [dia(true, 480, 1200), dia(true, 480, 1200)])).toBe(false)
    expect(horariosIguais(a, [dia(true, 510, 1200), dia(false, 480, 1200)])).toBe(false)
  })

  it('fechamento precisa ser depois da abertura (inclusive em dia fechado)', () => {
    expect(errosDosHorarios([dia(true, 480, 1200), dia(false, 600, 600), dia(true, 900, 840)])).toEqual([
      null,
      'O fechamento deve ser depois da abertura.',
      'O fechamento deve ser depois da abertura.',
    ])
  })

  it('o valor salvo aparece no campo mesmo fora da grade (ex.: 24h)', () => {
    expect(opcoesDeHora(480)).toBe(OPCOES_HORA)
    expect(opcoesDeHora(1440)).toContain(1440)
    expect(opcoesDeHora(1440).at(-1)).toBe(1440)
  })

  it('descreve os dias abertos começando na segunda', () => {
    expect(faixaDeDias([])).toBe('Nenhum dia')
    expect(faixaDeDias([0, 1, 2, 3, 4, 5, 6])).toBe('Todos os dias')
    expect(faixaDeDias([0])).toBe('Só domingo')
    expect(faixaDeDias([2, 3, 4, 5, 6])).toBe('Terça a sábado')
    // Sábado + domingo são seguidos numa semana que começa na segunda.
    expect(faixaDeDias([6, 0])).toBe('Sábado a domingo')
    expect(faixaDeDias([2, 4, 6])).toBe('Ter, Qui e Sáb')
  })

  it('soma as horas da semana e ignora dia fechado ou inválido', () => {
    const semana = [dia(false, 480, 1200), dia(true, 540, 1080), dia(true, 540, 1080), dia(true, 600, 600), dia(false, 0, 0), dia(false, 0, 0), dia(false, 0, 0)]
    expect(resumoDaSemana(semana)).toEqual({ abertos: [1, 2], minutosNaSemana: 1080, mediaPorDia: 540, faixa: 'Segunda a terça' })
  })

  it('copia o horário de um dia para outros, abrindo-os', () => {
    const semana = [dia(false, 480, 1200), dia(true, 540, 1080), dia(false, 480, 1200)]
    expect(primeiroDiaAberto(semana)).toBe(1)
    expect(copiarHorario(semana, 1, [0, 2])).toEqual([dia(true, 540, 1080), dia(true, 540, 1080), dia(true, 540, 1080)])
    expect(primeiroDiaAberto([dia(false, 0, 60)])).toBeNull()
  })
})
