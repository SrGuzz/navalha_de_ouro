import { describe, expect, it } from 'vitest'
import { formatarTempoRestante } from './pagamento'

describe('contador do PIX', () => {
  it('mostra minutos e segundos; acima de uma hora, horas também', () => {
    expect(formatarTempoRestante(899)).toBe('14:59')
    expect(formatarTempoRestante(59)).toBe('0:59')
    expect(formatarTempoRestante(3909)).toBe('1:05:09')
    expect(formatarTempoRestante(-5)).toBe('0:00')
  })
})
