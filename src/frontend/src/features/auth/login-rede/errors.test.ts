import { webcrypto } from 'node:crypto'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'

beforeEach(() => {
  vi.resetModules(); localStorage.clear(); sessionStorage.clear()
  document.body.innerHTML = '<div id="root"></div>'
  vi.stubGlobal('crypto', webcrypto); vi.stubGlobal('isSecureContext', true)
  vi.stubGlobal('location', {origin: 'https://b.example.test', pathname: '/admin/rede/iniciar.html', search: '?origemUnidadeId=a', replace: vi.fn()})
  vi.stubGlobal('navigator', {onLine: true, locks: {request: vi.fn((_name, _options, fn) => Promise.resolve().then(fn))}})
})
afterEach(() => vi.unstubAllGlobals())
vi.mock('@/lib/domain', () => ({isApexDomain: () => false, isPlatformDomain: () => false}))
vi.mock('@/lib/contextoDoHost', () => ({ehHostDeRede: () => false}))

it.each(['offline', 'network'])('falha %s no início usa português e identifica honestamente o destino do retorno', async (mode) => {
  if (mode === 'offline') Object.defineProperty(navigator, 'onLine', {value: false})
  const fetch = vi.fn().mockRejectedValue(new TypeError('Failed to fetch'))
  vi.stubGlobal('fetch', fetch)
  const {startLoginRede} = await import('./bootstrap')
  await startLoginRede('/admin/rede/iniciar.html', new URLSearchParams({origem: 'https://a.example.test', intencao: 'a'.repeat(43)}).toString())
  const root = document.getElementById('root')!
  expect(root.textContent).not.toContain('Failed to fetch')
  expect(root.textContent).toMatch(mode === 'offline' ? /Sem conexão/ : /Não foi possível conectar/)
  const links = [...root.querySelectorAll('a')]
  expect(links.find((link) => link.getAttribute('href') === '/admin')?.textContent).toBe(' Voltar ao painel desta unidade')
  expect(root.textContent).not.toContain('Voltar à unidade de origem')
  expect(fetch).toHaveBeenCalledTimes(mode === 'offline' ? 0 : 1)
  expect(sessionStorage.getItem('navalha:rede-pending')).toBeNull()
})
