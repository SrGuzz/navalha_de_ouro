import { describe, expect, it } from 'vitest'
import { gerarIcs } from './calendar'

describe('gerarIcs', () => {
  const base = {
    titulo: 'Corte — Navalha de Ouro',
    inicio: new Date(2026, 6, 7, 9, 0, 0), // 07/07/2026 09:00 local
    duracaoMin: 30,
  }

  it('monta um VEVENT válido com início/fim em horário local', () => {
    const ics = gerarIcs(base)

    expect(ics).toContain('BEGIN:VCALENDAR')
    expect(ics).toContain('BEGIN:VEVENT')
    expect(ics).toContain('END:VEVENT')
    expect(ics).toContain('END:VCALENDAR')
    // Início local e fim = início + duração (30 min).
    expect(ics).toContain('DTSTART:20260707T090000')
    expect(ics).toContain('DTEND:20260707T093000')
    // CRLF entre as linhas (exigência do formato).
    expect(ics).toContain('\r\n')
  })

  it('inclui local e descrição quando informados', () => {
    const ics = gerarIcs({ ...base, local: 'Rua dos Pinheiros, 742', descricao: 'Profissional: Bruno' })

    // Vírgula é escapada no texto iCalendar.
    expect(ics).toContain('LOCATION:Rua dos Pinheiros\\, 742')
    expect(ics).toContain('DESCRIPTION:Profissional: Bruno')
  })

  it('omite LOCATION/DESCRIPTION quando ausentes', () => {
    const ics = gerarIcs(base)

    expect(ics).not.toContain('LOCATION:')
    expect(ics).not.toContain('DESCRIPTION:')
  })

  it('quebra de linha na descrição vira \\n escapado', () => {
    const ics = gerarIcs({ ...base, descricao: 'Profissional: Bruno\nPagamento: Na barbearia' })

    expect(ics).toContain('DESCRIPTION:Profissional: Bruno\\nPagamento: Na barbearia')
  })
})
