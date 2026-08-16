import { describe, expect, it } from 'vitest'
import { PADDING_TOP, distribuirEmFaixas, gridHeight, heightFromDuration, horasMarcadas, topFromMinutes } from './constants'

describe('agenda positioning', () => {
  it('afasta as 8:00 da borda com um respiro no topo', () => {
    expect(topFromMinutes(8 * 60)).toBe(PADDING_TOP)
  })

  it('scales position by minutes elapsed since opening', () => {
    expect(topFromMinutes(9 * 60)).toBeCloseTo(60 * 1.3 + PADDING_TOP)
    expect(topFromMinutes(8 * 60 + 30)).toBeCloseTo(30 * 1.3 + PADDING_TOP)
  })

  it('scales block height by duration', () => {
    expect(heightFromDuration(45)).toBeCloseTo(45 * 1.3)
    expect(heightFromDuration(90)).toBeCloseTo(90 * 1.3)
  })

  it('spans the full 8h-20h window plus the vertical padding', () => {
    expect(gridHeight()).toBeCloseTo((20 - 8) * 60 * 1.3 + PADDING_TOP * 2)
  })

  it('marks one label per hour from 8 to 20', () => {
    const horas = horasMarcadas()
    expect(horas).toHaveLength(13)
    expect(horas[0].label).toBe('8:00')
    expect(horas.at(-1)?.label).toBe('20:00')
  })
})

describe('distribuirEmFaixas', () => {
  const ag = (id: string, inicioMin: number, duracaoMin: number) => ({ id, inicioMin, duracaoMin })
  const porId = (r: ReturnType<typeof distribuirEmFaixas<ReturnType<typeof ag>>>) =>
    Object.fromEntries(r.map((e) => [e.item.id, { faixa: e.faixa, faixas: e.faixas }]))

  it('mantém largura total quando nada se sobrepõe', () => {
    const r = porId(distribuirEmFaixas([ag('a', 540, 45), ag('b', 600, 45)]))
    expect(r.a).toEqual({ faixa: 0, faixas: 1 })
    expect(r.b).toEqual({ faixa: 0, faixas: 1 })
  })

  it('divide em duas colunas o cancelado e quem reaproveitou o horário', () => {
    const r = porId(distribuirEmFaixas([ag('cancelado', 930, 45), ag('novo', 930, 45)]))
    expect(r.cancelado).toEqual({ faixa: 0, faixas: 2 })
    expect(r.novo).toEqual({ faixa: 1, faixas: 2 })
  })

  it('trata sobreposição parcial', () => {
    const r = porId(distribuirEmFaixas([ag('a', 540, 60), ag('b', 570, 60)]))
    expect(r.a.faixa).toBe(0)
    expect(r.b.faixa).toBe(1)
    expect(r.a.faixas).toBe(2)
  })

  it('reaproveita a faixa que já vagou dentro do mesmo grupo', () => {
    // a e b se sobrepõem; c começa quando a termina → volta para a faixa 0.
    const r = porId(distribuirEmFaixas([ag('a', 540, 60), ag('b', 570, 90), ag('c', 600, 30)]))
    expect(r.a.faixa).toBe(0)
    expect(r.b.faixa).toBe(1)
    expect(r.c.faixa).toBe(0)
    expect(r.c.faixas).toBe(2)
  })

  it('separa grupos que não se tocam', () => {
    const r = porId(distribuirEmFaixas([ag('a', 540, 45), ag('b', 540, 45), ag('sozinho', 700, 45)]))
    expect(r.a.faixas).toBe(2)
    expect(r.b.faixas).toBe(2)
    expect(r.sozinho).toEqual({ faixa: 0, faixas: 1 })
  })

  it('não perde nem duplica itens', () => {
    const entrada = [ag('a', 540, 60), ag('b', 570, 60), ag('c', 700, 30)]
    const saida = distribuirEmFaixas(entrada)
    expect(saida).toHaveLength(3)
    expect(saida.map((e) => e.item.id).sort()).toEqual(['a', 'b', 'c'])
  })

  it('aceita lista vazia', () => {
    expect(distribuirEmFaixas([])).toEqual([])
  })
})
