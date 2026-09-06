import { describe, expect, it } from 'vitest'
import { gerarLinkGoogleAgenda } from './calendar'

describe('gerarLinkGoogleAgenda', () => {
  const base = {
    titulo: 'Corte — Navalha de Ouro',
    inicio: new Date(2026, 6, 7, 9, 0, 0), // 07/07/2026 09:00 local
    duracaoMin: 30,
  }

  it('aponta para a criação de evento do Google Agenda', () => {
    const url = gerarLinkGoogleAgenda(base)
    expect(url).toContain('https://calendar.google.com/calendar/render?')
    expect(url).toContain('action=TEMPLATE')
  })

  it('usa início/fim locais (fim = início + duração) e o fuso da barbearia', () => {
    const p = new URL(gerarLinkGoogleAgenda(base)).searchParams
    expect(p.get('dates')).toBe('20260707T090000/20260707T093000')
    expect(p.get('ctz')).toBe('America/Sao_Paulo')
    expect(p.get('text')).toBe('Corte — Navalha de Ouro')
  })

  it('inclui local e descrição quando informados', () => {
    const p = new URL(
      gerarLinkGoogleAgenda({ ...base, local: 'Rua dos Pinheiros, 742', descricao: 'Profissional: Bruno' }),
    ).searchParams
    expect(p.get('location')).toBe('Rua dos Pinheiros, 742')
    expect(p.get('details')).toBe('Profissional: Bruno')
  })

  it('omite local e descrição quando ausentes', () => {
    const p = new URL(gerarLinkGoogleAgenda(base)).searchParams
    expect(p.has('location')).toBe(false)
    expect(p.has('details')).toBe(false)
  })
})
