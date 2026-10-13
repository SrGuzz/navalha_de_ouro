import { describe, expect, it } from 'vitest'
import { renderHook } from '@testing-library/react'
import { definirTituloPadrao, localDaBarbearia, tituloDaVitrine, tituloDosPlanos, tituloDosServicos, useTituloDaPagina } from './seo'

const endereco = { cep: '30140071', logradouro: 'Rua da Bahia', numero: '100', complemento: null, bairro: 'Centro', cidade: 'Belo Horizonte', uf: 'MG' }

describe('títulos das páginas públicas (iguais aos do servidor)', () => {
  it('vitrine com bairro e cidade, sem repetir "Barbearia"', () => {
    // Mesmo texto que o SeoTest do backend espera para esta barbearia.
    expect(tituloDaVitrine({ nome: 'Barbearia Corte Fino', enderecoDetalhado: endereco })).toBe('Barbearia Corte Fino em Centro, Belo Horizonte | Agende online')
    expect(tituloDaVitrine({ nome: 'Studio Norte', enderecoDetalhado: { ...endereco, bairro: '' } })).toBe('Studio Norte – Barbearia em Belo Horizonte | Agende online')
    expect(tituloDaVitrine({ nome: 'Studio Norte', enderecoDetalhado: null })).toBe('Studio Norte – Barbearia | Agende online')
    expect(tituloDaVitrine({ nome: 'Barbearia do Zé' })).toBe('Barbearia do Zé | Agende online')
    expect(localDaBarbearia(null)).toBeNull()
  })

  it('serviços e planos', () => {
    expect(tituloDosServicos('Barbearia Corte Fino')).toBe('Serviços e preços | Barbearia Corte Fino')
    expect(tituloDosPlanos('Barbearia Corte Fino')).toBe('Planos de assinatura | Barbearia Corte Fino')
  })

  it('a página põe o título dela e, ao sair, volta o nome da barbearia', () => {
    definirTituloPadrao('Barbearia Corte Fino')
    expect(document.title).toBe('Barbearia Corte Fino')

    const { unmount } = renderHook(() => useTituloDaPagina('Serviços e preços | Barbearia Corte Fino'))
    expect(document.title).toBe('Serviços e preços | Barbearia Corte Fino')
    // O nome chega depois (consulta da barbearia): não passa por cima do título da página.
    definirTituloPadrao('Barbearia Corte Fino')
    expect(document.title).toBe('Serviços e preços | Barbearia Corte Fino')

    unmount()
    expect(document.title).toBe('Barbearia Corte Fino')
  })
})
