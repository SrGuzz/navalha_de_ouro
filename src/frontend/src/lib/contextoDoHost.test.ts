import { afterEach, describe, expect, it, vi } from 'vitest'
import { MARCADOR_DO_HOST, ehHostDeRede } from './contextoDoHost'

function documento(...metas: Array<[nome: string, conteudo: string]>): Document {
  const doc = document.implementation.createHTMLDocument('x')
  for (const [nome, conteudo] of metas) {
    const m = doc.createElement('meta')
    m.setAttribute('name', nome)
    m.setAttribute('content', conteudo)
    doc.head.appendChild(m)
  }
  return doc
}

afterEach(() => {
  vi.unstubAllEnvs()
  vi.resetModules()
})

describe('ehHostDeRede (marcador do servidor)', () => {
  it('reconhece só um marcador exato "network"', () => {
    expect(ehHostDeRede(documento([MARCADOR_DO_HOST, 'network']), 'rede.awcode.com.br')).toBe(true)
  })

  it('sem marcador nunca é rede, nem com nome de subdomínio ou query sugestivos', () => {
    window.history.replaceState(null, '', '/?rede=premium&host-context=network')
    expect(ehHostDeRede(documento(), 'rede-premium.awcode.com.br')).toBe(false)
    expect(ehHostDeRede(documento(['description', 'network']), 'rede.awcode.com.br')).toBe(false)
    window.history.replaceState(null, '', '/')
  })

  it('ignora valor diferente, vazio ou marcador duplicado', () => {
    expect(ehHostDeRede(documento([MARCADOR_DO_HOST, 'Network']), 'rede.awcode.com.br')).toBe(false)
    expect(ehHostDeRede(documento([MARCADOR_DO_HOST, 'tenant']), 'rede.awcode.com.br')).toBe(false)
    expect(ehHostDeRede(documento([MARCADOR_DO_HOST, '']), 'rede.awcode.com.br')).toBe(false)
    expect(ehHostDeRede(documento([MARCADOR_DO_HOST, 'network'], [MARCADOR_DO_HOST, 'network']), 'rede.awcode.com.br')).toBe(false)
  })

  it('domínio-base, www e plataforma nunca viram rede, mesmo com o marcador', async () => {
    vi.stubEnv('VITE_TENANT_DOMAIN', 'awcode.com.br')
    vi.resetModules()
    const { ehHostDeRede: comDominio } = await import('./contextoDoHost')
    const doc = documento([MARCADOR_DO_HOST, 'network'])
    expect(comDominio(doc, 'awcode.com.br')).toBe(false)
    expect(comDominio(doc, 'www.awcode.com.br')).toBe(false)
    expect(comDominio(doc, 'app.awcode.com.br')).toBe(false)
    expect(comDominio(doc, 'rede-premium.awcode.com.br')).toBe(true)
  })
})
