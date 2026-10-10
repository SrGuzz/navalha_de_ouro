import { afterEach, describe, expect, it } from 'vitest'
import { aparenciaLembrada, aplicarAparencia, aplicarAparenciaLembrada, ehRotaDoSite, lembrarAparencia, limparAparencia } from './aparencia'

const raiz = () => document.documentElement

describe('aplicação do tema no site', () => {
  afterEach(() => {
    limparAparencia()
    localStorage.clear()
  })

  it('tema claro aplica as variáveis, o data-tema e o color-scheme; limpar volta ao padrão', () => {
    aplicarAparencia({ tema: 'claro', corDestaque: '#2f6fe0' }, false)
    expect(raiz().dataset.tema).toBe('claro')
    expect(raiz().style.getPropertyValue('--site-surface')).toBe('#f7f6f2')
    expect(raiz().style.getPropertyValue('--gold')).not.toBe('')
    expect(raiz().style.getPropertyValue('color-scheme')).toBe('light')

    limparAparencia()
    expect(raiz().dataset.tema).toBeUndefined()
    expect(raiz().style.getPropertyValue('--site-surface')).toBe('')
    expect(raiz().style.getPropertyValue('--gold')).toBe('')
  })

  it('escuro + dourado não sobrescreve nada (é o visual do CSS)', () => {
    aplicarAparencia({ tema: 'escuro', corDestaque: null }, true)
    expect(raiz().dataset.tema).toBe('escuro')
    expect(raiz().style.getPropertyValue('--gold')).toBe('')
  })

  it('automático segue o aparelho', () => {
    aplicarAparencia({ tema: 'automatico', corDestaque: null }, true)
    expect(raiz().dataset.tema).toBe('claro')
    aplicarAparencia({ tema: 'automatico', corDestaque: null }, false)
    expect(raiz().dataset.tema).toBe('escuro')
  })

  it('lembra a última aparência e só a aplica cedo nas rotas do site', () => {
    lembrarAparencia({ tema: 'claro', corDestaque: '#9b2c4a' })
    expect(aparenciaLembrada()).toEqual({ tema: 'claro', corDestaque: '#9b2c4a' })

    aplicarAparenciaLembrada('/admin/agenda')
    expect(raiz().dataset.tema).toBeUndefined()
    aplicarAparenciaLembrada('/agendar')
    expect(raiz().dataset.tema).toBe('claro')
  })

  it('reconhece as rotas do site', () => {
    expect(ehRotaDoSite('/')).toBe(true)
    expect(ehRotaDoSite('/agendar/pix')).toBe(true)
    expect(ehRotaDoSite('/conta/extrato')).toBe(true)
    expect(ehRotaDoSite('/admin')).toBe(false)
    expect(ehRotaDoSite('/platform/login')).toBe(false)
    expect(ehRotaDoSite('/redefinir-senha')).toBe(false)
  })
})
