import { describe, expect, it } from 'vitest'
import { gridHeight, heightFromDuration, horasMarcadas, topFromMinutes } from './constants'

describe('agenda positioning', () => {
  it('places 8:00 at the top of the grid', () => {
    expect(topFromMinutes(8 * 60)).toBe(0)
  })

  it('scales position by minutes elapsed since opening', () => {
    expect(topFromMinutes(9 * 60)).toBeCloseTo(60 * 1.3)
    expect(topFromMinutes(8 * 60 + 30)).toBeCloseTo(30 * 1.3)
  })

  it('scales block height by duration', () => {
    expect(heightFromDuration(45)).toBeCloseTo(45 * 1.3)
    expect(heightFromDuration(90)).toBeCloseTo(90 * 1.3)
  })

  it('spans the full 8h-20h window', () => {
    expect(gridHeight()).toBeCloseTo((20 - 8) * 60 * 1.3)
  })

  it('marks one label per hour from 8 to 20', () => {
    const horas = horasMarcadas()
    expect(horas).toHaveLength(13)
    expect(horas[0].label).toBe('8:00')
    expect(horas.at(-1)?.label).toBe('20:00')
  })
})
