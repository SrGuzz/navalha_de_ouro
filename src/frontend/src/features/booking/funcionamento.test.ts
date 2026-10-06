import { describe, expect, it } from 'vitest'
import type { Barbeiro, HorarioFuncionamento } from '@/types/domain'
import { formatarHora, notaGeral, resumoHorarios, statusFuncionamento } from './funcionamento'

const fechado: HorarioFuncionamento = { aberto: false, inicioMin: 480, fimMin: 1200 }
const semana: HorarioFuncionamento = { aberto: true, inicioMin: 480, fimMin: 1200 }
const sabado: HorarioFuncionamento = { aberto: true, inicioMin: 480, fimMin: 1080 }
// Índice = dia da semana (0 = domingo): Ter–Sex 8h–20h, Sáb 8h–18h, Dom/Seg fechado.
const HORARIOS = [fechado, fechado, semana, semana, semana, semana, sabado]

// 2026-10-06 é uma terça-feira.
const em = (dia: number, hora: number, minuto = 0) => new Date(2026, 9, dia, hora, minuto)

describe('funcionamento', () => {
  it('formata horas', () => {
    expect(formatarHora(480)).toBe('8h')
    expect(formatarHora(510)).toBe('8h30')
  })

  it('status: aberto, antes de abrir, depois de fechar e dia fechado', () => {
    expect(statusFuncionamento(HORARIOS, em(6, 10))).toEqual({ aberto: true, texto: 'Aberto agora · fecha às 20h' })
    expect(statusFuncionamento(HORARIOS, em(6, 7, 30))).toEqual({ aberto: false, texto: 'Fechado · abre hoje às 8h' })
    expect(statusFuncionamento(HORARIOS, em(6, 21))).toEqual({ aberto: false, texto: 'Fechado · abre amanhã às 8h' })
    // Domingo (11/10): segunda fechada, abre só na terça.
    expect(statusFuncionamento(HORARIOS, em(11, 12))).toEqual({ aberto: false, texto: 'Fechado · abre terça às 8h' })
    expect(statusFuncionamento(undefined)).toBeNull()
  })

  it('agrupa o quadro de horários e junta os dias fechados', () => {
    expect(resumoHorarios(HORARIOS)).toEqual([
      { dias: 'Ter – Sex', horario: '8h — 20h' },
      { dias: 'Sábado', horario: '8h — 18h' },
      { dias: 'Dom / Seg', horario: null },
    ])
  })

  it('nota geral pondera pelas avaliações de cada profissional', () => {
    const b = (notaMedia: number, avaliacoes: number) => ({ notaMedia, avaliacoes }) as Barbeiro
    expect(notaGeral([b(5, 30), b(4, 10)])).toEqual({ nota: 4.8, total: 40 })
    expect(notaGeral([b(5, 0)])).toBeNull()
  })
})
