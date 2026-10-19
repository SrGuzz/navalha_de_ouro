import { describe, expect, it } from 'vitest'
import { professionalRuleIssue, resumirRegraProfissionais } from './professional-rules'

describe('Regras de profissionais do plano', () => {
  it('explica teto flexível sem prometer cota reservada', () => {
    expect(
      resumirRegraProfissionais(
        {
          mode: 'flexible',
          barberIds: [],
          groups: [{ id: 'g1', barberIds: ['j'], limit: 2 }],
        },
        [{ id: 'j', nome: 'João' }],
      ),
    ).toContain('João: até 2')
  })
  it('valida sobreposição, totais separados e quantidade ilimitada', () => {
    expect(
      professionalRuleIssue(
        {
          mode: 'separate',
          barberIds: [],
          groups: [{ id: 'g1', barberIds: ['j'], limit: 2 }],
        },
        4,
      ),
    ).toMatch(/soma/)
    expect(
      professionalRuleIssue(
        {
          mode: 'flexible',
          barberIds: [],
          groups: [
            { id: 'g1', barberIds: ['j'], limit: 2 },
            { id: 'g2', barberIds: ['j'], limit: 2 },
          ],
        },
        4,
      ),
    ).toMatch(/mais de um grupo/)
    expect(
      professionalRuleIssue(
        {
          mode: 'flexible',
          barberIds: [],
          groups: [{ id: 'g1', barberIds: ['j'], limit: 2 }],
        },
        'ilimitado',
      ),
    ).toMatch(/quantidade finita/)
  })
  it('não descarta regra ao profissional deixar de constar na lista ativa', () => {
    expect(resumirRegraProfissionais({ mode: 'selected', barberIds: ['j'], groups: [] }, [])).toMatch(
      /Profissional indisponível/,
    )
  })
})
