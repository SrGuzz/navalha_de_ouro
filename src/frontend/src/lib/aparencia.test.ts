import { afterEach, describe, expect, it } from 'vitest'
import { aparenciaLembrada, aplicarAparencia, aplicarAparenciaLembrada, ehRotaDoPainel, ehRotaDoSite, lembrarAparencia, limparAparencia } from './aparencia'
import { COR_PADRAO, derivarDestaque } from './tema'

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

describe('aparência do painel', () => {
  afterEach(() => {
    limparAparencia()
    localStorage.clear()
  })

  it('a cor da barbearia vale no painel, mas "confirmado" fica no dourado (não confunde com outros status)', () => {
    const dourado = derivarDestaque(COR_PADRAO, 'escuro').vars['--status-confirmado-border']

    aplicarAparencia({ tema: 'escuro', corDestaque: '#2f6fe0' }, false, 'painel')
    expect(raiz().style.getPropertyValue('--gold')).not.toBe('')
    expect(raiz().style.getPropertyValue('--status-confirmado-border')).toBe(dourado)

    // No site, "confirmado" segue a cor da barbearia.
    aplicarAparencia({ tema: 'escuro', corDestaque: '#2f6fe0' }, false, 'site')
    expect(raiz().style.getPropertyValue('--status-confirmado-border')).not.toBe(dourado)
  })

  it('site e painel são lembrados separados e cada um vale cedo na sua rota', () => {
    lembrarAparencia({ tema: 'claro', corDestaque: null }, 'painel')
    expect(aparenciaLembrada('site')).toBeNull()

    aplicarAparenciaLembrada('/agendar')
    expect(raiz().dataset.tema).toBeUndefined()
    aplicarAparenciaLembrada('/platform/tenants')
    expect(raiz().dataset.tema).toBeUndefined()
    aplicarAparenciaLembrada('/admin/agenda')
    expect(raiz().dataset.tema).toBe('claro')
  })

  it('reconhece as rotas do painel (a plataforma fica de fora)', () => {
    expect(ehRotaDoPainel('/admin')).toBe(true)
    expect(ehRotaDoPainel('/admin/login')).toBe(true)
    expect(ehRotaDoPainel('/administrador')).toBe(false)
    expect(ehRotaDoPainel('/platform')).toBe(false)
  })
})
