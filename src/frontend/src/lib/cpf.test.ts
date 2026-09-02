import { describe, expect, it } from 'vitest'
import { cpfDigitos, cpfValido, formatarCpf } from './cpf'

describe('cpf', () => {
  it('valida CPF correto e rejeita inválidos', () => {
    expect(cpfValido('111.444.777-35')).toBe(true)
    expect(cpfValido('11144477735')).toBe(true)
    expect(cpfValido('111.111.111-11')).toBe(false) // todos iguais
    expect(cpfValido('123.456.789-00')).toBe(false) // dígitos errados
    expect(cpfValido('123')).toBe(false) // curto
  })

  it('formata com máscara conforme digita', () => {
    expect(formatarCpf('11144477735')).toBe('111.444.777-35')
    expect(formatarCpf('111444')).toBe('111.444')
    expect(formatarCpf('abc111')).toBe('111') // ignora não-dígitos
  })

  it('extrai só os 11 dígitos', () => {
    expect(cpfDigitos('111.444.777-35')).toBe('11144477735')
    expect(cpfDigitos('111444777350000')).toBe('11144477735') // corta em 11
  })
})
