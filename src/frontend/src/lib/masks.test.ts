import { describe, expect, it } from 'vitest'
import { maskCnpj } from './masks'

describe('maskCnpj', () => {
  it('formata um CNPJ completo', () => {
    expect(maskCnpj('12345678000199')).toBe('12.345.678/0001-99')
  })

  it('formata progressivamente conforme digita', () => {
    expect(maskCnpj('12')).toBe('12')
    expect(maskCnpj('1234')).toBe('12.34')
    expect(maskCnpj('12345678')).toBe('12.345.678')
    expect(maskCnpj('123456780001')).toBe('12.345.678/0001')
  })

  it('ignora não-dígitos e limita a 14 dígitos', () => {
    expect(maskCnpj('12.345.678/0001-99')).toBe('12.345.678/0001-99')
    expect(maskCnpj('12345678000199999')).toBe('12.345.678/0001-99')
    expect(maskCnpj('abc12')).toBe('12')
  })

  it('string vazia continua vazia', () => {
    expect(maskCnpj('')).toBe('')
  })
})
