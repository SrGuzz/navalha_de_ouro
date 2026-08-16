import { describe, expect, it } from 'vitest'
import { diaDaSemanaISO, formatarMinutos, janelaDoDia, minutosAgora, rotuloEscala, slotsDaJanela } from './expediente'
import type { Barbearia, Barbeiro } from '@/types/domain'

const FECHADO = { aberto: false, inicioMin: 480, fimMin: 1200 }
const ABERTO = { aberto: true, inicioMin: 480, fimMin: 1200 }

// Dom e seg fechados; sábado (índice 6) fecha mais cedo, às 18h.
const barbearia: Barbearia = {
  id: 'x',
  nome: 'Navalha',
  horarios: [FECHADO, FECHADO, ABERTO, ABERTO, ABERTO, ABERTO, { aberto: true, inicioMin: 480, fimMin: 1080 }],
}

function barbeiro(overrides: Partial<Barbeiro> = {}): Barbeiro {
  return {
    id: 'b1',
    nome: 'Rafael Torres',
    iniciais: 'RT',
    cor: '#C9A227',
    especialidades: 'Degradê',
    notaMedia: 4.9,
    avaliacoes: 10,
    horario: 'Ter–Sáb, 9h–19h',
    diasTrabalho: [2, 3, 4, 5, 6],
    inicioMin: 540,
    fimMin: 1140,
    ativo: true,
    ...overrides,
  }
}

describe('formatarMinutos', () => {
  it('omite os minutos na hora cheia', () => {
    expect(formatarMinutos(540)).toBe('9h')
    expect(formatarMinutos(1200)).toBe('20h')
  })

  it('mostra os minutos quando existem', () => {
    expect(formatarMinutos(570)).toBe('9h30')
    expect(formatarMinutos(1145)).toBe('19h05')
  })
})

describe('diaDaSemanaISO', () => {
  it('lê o dia sem escorregar por fuso horário', () => {
    // 2026-07-12 é um domingo; interpretar como UTC devolveria sábado no Brasil.
    expect(diaDaSemanaISO('2026-07-12')).toBe(0)
    expect(diaDaSemanaISO('2026-07-07')).toBe(2)
  })
})

describe('rotuloEscala', () => {
  it('resume bloco contínuo como intervalo', () => {
    expect(rotuloEscala([2, 3, 4, 5, 6], 540, 1140)).toBe('Ter–Sáb, 9h–19h')
  })

  it('entende a semana que dá a volta', () => {
    expect(rotuloEscala([0, 3, 4, 5, 6], 540, 1140)).toBe('Qua–Dom, 9h–19h')
  })

  it('lista dias soltos', () => {
    expect(rotuloEscala([1, 3, 5], 480, 1080)).toBe('Seg · Qua · Sex, 8h–18h')
  })

  it('avisa quando não há escala', () => {
    expect(rotuloEscala([], 540, 1140)).toContain('Sem escala definida')
  })
})

describe('janelaDoDia', () => {
  it('devolve null em dia fechado, mesmo se o barbeiro trabalharia', () => {
    const seg = barbeiro({ diasTrabalho: [1, 2, 3, 4, 5] })
    expect(janelaDoDia(1, barbearia, seg)).toBeNull()
  })

  it('devolve null em dia de folga do barbeiro', () => {
    // Sábado a loja abre, mas este barbeiro só atende de seg a sex.
    const semSabado = barbeiro({ diasTrabalho: [1, 2, 3, 4, 5] })
    expect(janelaDoDia(6, barbearia, semSabado)).toBeNull()
  })

  it('intersecta funcionamento e escala', () => {
    // Terça: loja 8h–20h, barbeiro 9h–19h → 9h–19h.
    expect(janelaDoDia(2, barbearia, barbeiro())).toEqual({ inicioMin: 540, fimMin: 1140 })
  })

  it('o fechamento mais cedo da loja vence a escala mais longa', () => {
    // Sábado: loja fecha 18h, barbeiro iria até 19h.
    expect(janelaDoDia(6, barbearia, barbeiro())).toEqual({ inicioMin: 540, fimMin: 1080 })
  })

  it('sem barbeiro, usa só o funcionamento da loja', () => {
    expect(janelaDoDia(2, barbearia)).toEqual({ inicioMin: 480, fimMin: 1200 })
    expect(janelaDoDia(0, barbearia)).toBeNull()
  })

  it('devolve null quando a interseção é vazia', () => {
    // Barbeiro só à noite, depois de a loja fechar.
    const noturno = barbeiro({ inicioMin: 1260, fimMin: 1380 })
    expect(janelaDoDia(2, barbearia, noturno)).toBeNull()
  })

  it('sem barbearia carregada, não inventa disponibilidade', () => {
    expect(janelaDoDia(2, undefined, barbeiro())).toBeNull()
  })
})

describe('slotsDaJanela', () => {
  it('não gera nada sem janela', () => {
    expect(slotsDaJanela(null)).toEqual([])
  })

  it('gera de 30 em 30 dentro da janela', () => {
    const slots = slotsDaJanela({ inicioMin: 540, fimMin: 660 }, 30)
    expect(slots).toEqual(['09:00', '09:30', '10:00', '10:30'])
  })

  it('reserva espaço para a duração do serviço', () => {
    const slots = slotsDaJanela({ inicioMin: 540, fimMin: 660 }, 60)
    expect(slots).toEqual(['09:00', '09:30', '10:00'])
  })

  it('descarta os horários que já passaram, mantendo a grade alinhada', () => {
    // Agora seriam 9h15 → 9h00 já passou; a grade segue 9h30, 10h00…
    const slots = slotsDaJanela({ inicioMin: 540, fimMin: 660 }, 30, 30, 555)
    expect(slots).toEqual(['09:30', '10:00', '10:30'])
  })

  it('fica vazio quando o expediente do dia já encerrou', () => {
    // Corte às 20h para uma janela que fecha às 11h → nada sobra.
    expect(slotsDaJanela({ inicioMin: 540, fimMin: 660 }, 30, 30, 1200)).toEqual([])
  })
})

describe('minutosAgora', () => {
  it('converte hora:minuto em minutos desde a meia-noite', () => {
    expect(minutosAgora(new Date('2026-08-14T09:15:00'))).toBe(555)
    expect(minutosAgora(new Date('2026-08-14T00:00:00'))).toBe(0)
  })
})
