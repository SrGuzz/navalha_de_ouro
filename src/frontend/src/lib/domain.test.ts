import { describe, expect, it } from 'vitest'
import { classifyHost } from './domain'

describe('classifyHost', () => {
  it('reserva o domínio raiz e www para o site institucional', () => {
    expect(classifyHost('awcode.com.br', 'awcode.com.br')).toBe('corporate')
    expect(classifyHost('www.awcode.com.br', 'awcode.com.br')).toBe('corporate')
  })

  it('reserva app para o painel da plataforma', () => {
    expect(classifyHost('app.awcode.com.br', 'awcode.com.br')).toBe('platform')
  })

  it('trata os demais subdomínios como barbearias', () => {
    expect(classifyHost('navalha.awcode.com.br', 'awcode.com.br')).toBe('tenant')
    expect(classifyHost('barbearia-centro.awcode.com.br', 'awcode.com.br')).toBe('tenant')
  })

  it('mantém o fluxo de desenvolvimento quando não há domínio configurado', () => {
    expect(classifyHost('localhost', undefined)).toBe('tenant')
  })
})
