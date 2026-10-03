import { describe, expect, it } from 'vitest'
import { CACHE_PREFIX, CACHE_VERSION, NAVIGATION_DENYLIST, SHELL_URL, isAppNavigation, isPrecacheable, isStaleCache } from './sw-rules'

const ORIGEM = 'https://navalha.albert.dev.br'
const nav = (caminho: string, origem = ORIGEM) => isAppNavigation(new URL(caminho, origem), ORIGEM)

describe('sw-rules — o que pode ir para o cache', () => {
  it('aceita só o shell e arquivos estáticos do build', () => {
    expect(isPrecacheable('index.html')).toBe(true)
    expect(isPrecacheable(SHELL_URL)).toBe(true)
    expect(isPrecacheable('assets/index-BMPePrDH.js')).toBe(true)
    expect(isPrecacheable('assets/index-C5c0c-JQ.css')).toBe(true)
    expect(isPrecacheable('assets/inter-latin-wght-normal-Dx4kXJAl.woff2')).toBe(true)
    expect(isPrecacheable('pwa-192x192.png')).toBe(true)
  })

  it('nunca aceita API, manifesto dinâmico, MSW ou o próprio service worker', () => {
    for (const url of [
      '/api/barbearia',
      'api/agendamentos',
      '/api/pagamentos/pix',
      '/api',
      '/api?x=1',
      '/manifest.webmanifest',
      '/mockServiceWorker.js',
      'mockServiceWorker.js',
      '/sw.js',
      '/sanctum/csrf-cookie',
      '/up',
    ]) {
      expect(isPrecacheable(url), url).toBe(false)
    }
  })

  it('nunca aceita URL absoluta — o cache de um tenant não referencia outra origem', () => {
    expect(isPrecacheable('https://studio.albert.dev.br/assets/index.js')).toBe(false)
    expect(isPrecacheable('//studio.albert.dev.br/assets/index.js')).toBe(false)
    expect(isPrecacheable('https://maps.googleapis.com/maps/api/js')).toBe(false)
    expect(isPrecacheable('https://www.asaas.com/checkout.js')).toBe(false)
  })

  it('não aceita respostas dinâmicas sem extensão estática', () => {
    expect(isPrecacheable('/conta')).toBe(false)
    expect(isPrecacheable('/agendar/pix')).toBe(false)
  })
})

describe('sw-rules — navegação', () => {
  it('rotas da SPA (inclusive profundas) podem cair no shell offline', () => {
    expect(nav('/')).toBe(true)
    expect(nav('/agendar')).toBe(true)
    expect(nav('/conta/assinaturas')).toBe(true)
    expect(nav('/admin/agenda')).toBe(true)
    expect(nav('/platform/tenants')).toBe(true)
  })

  it('API, manifesto, arquivos e outras origens nunca são tratados como navegação da SPA', () => {
    expect(nav('/api/barbearia')).toBe(false)
    expect(nav('/manifest.webmanifest')).toBe(false)
    expect(nav('/sw.js')).toBe(false)
    expect(nav('/pwa-192x192.png')).toBe(false)
    expect(nav('/', 'https://studio.albert.dev.br')).toBe(false)
  })

  it('a denylist da NavigationRoute também cobre caminhos com query string', () => {
    const bloqueia = (p: string) => NAVIGATION_DENYLIST.some((re) => re.test(p))
    expect(bloqueia('/api/agendamentos?pagina=2')).toBe(true)
    expect(bloqueia('/manifest.webmanifest?v=2')).toBe(true)
    expect(bloqueia('/assets/index.js?v=1')).toBe(true)
    expect(bloqueia('/agendar?servico=1')).toBe(false)
    expect(bloqueia('/apis-de-terceiros')).toBe(false)
  })
})

describe('sw-rules — versões de cache', () => {
  it('apaga só caches desta PWA de versões antigas', () => {
    expect(isStaleCache(`${CACHE_PREFIX}-precache-v0`)).toBe(true)
    expect(isStaleCache(`${CACHE_PREFIX}-precache-${CACHE_VERSION}`)).toBe(false)
    expect(isStaleCache('outro-app-cache')).toBe(false)
  })
})
