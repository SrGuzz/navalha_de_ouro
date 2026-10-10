import { describe, expect, it } from 'vitest'
import { OPCOES_HORA, errosDosHorarios, horariosIguais, opcoesDeHora } from './horarios'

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
})
