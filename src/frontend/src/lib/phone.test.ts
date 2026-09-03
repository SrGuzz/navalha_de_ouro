import { describe, expect, it } from 'vitest'
import { formatarTelefone, telefoneDigitos, telefoneValido } from './phone'

describe('telefone brasileiro', () => {
  it.each([
    ['11987124432', '(11) 98712-4432'],
    ['+55 31 98324-5405', '(31) 98324-5405'],
    ['1132345678', '(11) 3234-5678'],
    ['55987654321', '(55) 98765-4321'],
  ])('formata %s', (input, expected) => {
    expect(formatarTelefone(input)).toBe(expected)
    expect(telefoneValido(input)).toBe(true)
  })

  it.each(['12345', '10999999999', '11888887777', '1161234567', '11111111111'])('recusa %s', (input) => {
    expect(telefoneValido(input)).toBe(false)
  })

  it('remove o código do Brasil sem confundir o DDD 55', () => {
    expect(telefoneDigitos('+55 11 98712-4432')).toBe('11987124432')
    expect(telefoneDigitos('55987654321')).toBe('55987654321')
  })
})
