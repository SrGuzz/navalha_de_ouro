import { describe, expect, it } from 'vitest'
import { ENDERECO_VAZIO, enderecoDoMapa, enderecoParaMapa, enderecoVazio, errosDoEndereco, maskCep } from './endereco'

const SE = { cep: '01001-000', logradouro: 'Praça da Sé', numero: '100', complemento: 'Sala 4', bairro: 'Sé', cidade: 'São Paulo', uf: 'SP' }

describe('endereço da barbearia', () => {
  it('máscara do CEP', () => {
    expect(maskCep('01001000')).toBe('01001-000')
    expect(maskCep('0100')).toBe('0100')
    expect(maskCep('01001-000123')).toBe('01001-000')
  })

  it('o mapa usa o endereço sem o complemento', () => {
    expect(enderecoParaMapa(SE)).toBe('Praça da Sé, 100 - Sé, São Paulo - SP, 01001-000')
  })

  it('mapa da barbearia: partes quando existem, senão o texto livre', () => {
    expect(enderecoDoMapa({ endereco: 'Rua A, 1', enderecoDetalhado: SE })).toBe('Praça da Sé, 100 - Sé, São Paulo - SP, 01001-000')
    expect(enderecoDoMapa({ endereco: '  Rua Antiga, 10  ', enderecoDetalhado: null })).toBe('Rua Antiga, 10')
    expect(enderecoDoMapa(undefined)).toBe('')
  })

  it('valida o que falta, com as mesmas regras do servidor', () => {
    expect(errosDoEndereco(SE)).toEqual({})
    expect(errosDoEndereco({ ...ENDERECO_VAZIO, logradouro: 'Rua X' })).toEqual({
      cep: 'Informe o CEP com 8 números.', numero: 'Informe o número (ou S/N).', bairro: 'Informe o bairro.',
      cidade: 'Informe a cidade.', uf: 'Escolha o estado (UF).',
    })
    expect(enderecoVazio(ENDERECO_VAZIO)).toBe(true)
    expect(enderecoVazio({ ...ENDERECO_VAZIO, numero: '1' })).toBe(false)
  })
})
