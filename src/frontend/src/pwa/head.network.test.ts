import { afterEach, describe, expect, it } from 'vitest'
import { MARCADOR_DO_HOST } from '@/lib/contextoDoHost'
import { aplicarHead, contextoAtual, contextoInstalavel } from './head'

function marcar(conteudo = 'network') {
  const m = document.createElement('meta')
  m.setAttribute('name', MARCADOR_DO_HOST)
  m.setAttribute('content', conteudo)
  document.head.appendChild(m)
}

afterEach(() => {
  document.head.innerHTML = ''
})

const tagsDeWebApp = () =>
  document.head.querySelectorAll(
    'link[rel="manifest"], meta[name="apple-mobile-web-app-capable"], meta[name="mobile-web-app-capable"], meta[name="apple-mobile-web-app-title"], meta[name="apple-mobile-web-app-status-bar-style"]',
  )

describe('head no endereço de rede', () => {
  it('o marcador do servidor define o contexto network', () => {
    expect(contextoAtual()).toBe('tenant')
    marcar()
    expect(contextoAtual()).toBe('network')
  })

  it('network não é instalável; os outros contextos continuam como antes', () => {
    expect(contextoInstalavel('network')).toBe(false)
    expect(contextoInstalavel('corporate')).toBe(false)
    expect(contextoInstalavel('tenant')).toBe(true)
    expect(contextoInstalavel('platform')).toBe(true)
  })

  it('remove manifesto e tags de web app, mesmo vindos de antes', () => {
    aplicarHead('tenant', true)
    expect(tagsDeWebApp().length).toBeGreaterThan(0)
    aplicarHead('network', true)
    expect(tagsDeWebApp()).toHaveLength(0)
  })

  it('barbearia continua recebendo manifesto e tags', () => {
    aplicarHead('tenant', true)
    expect(document.head.querySelector('link[rel="manifest"]')?.getAttribute('href')).toBe('/manifest.webmanifest')
    expect(document.head.querySelector('meta[name="apple-mobile-web-app-capable"]')).not.toBeNull()
  })
})
