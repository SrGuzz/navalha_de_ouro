import { afterEach, expect, it, vi } from 'vitest'
import { DOCS } from './protocol'
import { NAVIGATION_DENYLIST, isPrecacheable, isAppNavigation } from '@/pwa/sw-rules'

afterEach(() => { vi.unstubAllGlobals(); vi.doUnmock('@/features/auth/login-rede/bootstrap') })

it.each(Object.values(DOCS))('limpa fragmento de %s antes de avaliar o bootstrap mínimo', async (pathname) => {
  vi.resetModules()
  document.body.innerHTML = '<div id="root"></div>'
  const history = {replaceState: vi.fn(() => {loc.hash = ''})}
  const loc = {pathname, search: '', hash: '#codigo=secret&state=state'}
  vi.stubGlobal('location', loc); vi.stubGlobal('history', history)
  const start = vi.fn(() => {
    expect(loc.hash).toBe('')
    expect(history.replaceState).toHaveBeenCalledBefore(start)
  })
  vi.doMock('@/features/auth/login-rede/bootstrap', () => { expect(loc.hash).toBe(''); return {startLoginRede: start} })
  await import('@/main')
  await vi.waitFor(() => expect(start).toHaveBeenCalledWith(pathname, 'codigo=secret&state=state'))
  expect(document.querySelector('link[rel=manifest]')).toBeNull()
})

it('documentos canônicos e aliases nunca caem no shell nem no precache novo', () => {
  for (const path of [...Object.values(DOCS), '/admin/rede/iniciar', '/admin/rede/retorno.html/']) {
    expect(NAVIGATION_DENYLIST.some((re) => re.test(path))).toBe(true)
    expect(isPrecacheable(path)).toBe(false)
    expect(isAppNavigation(new URL(path, 'https://a.test'), 'https://a.test')).toBe(false)
  }
  // The deployed legacy worker already rejects the canonical extension.
  const legacyExtension = /\/[^/?#]+\.[a-z0-9]+(?=[?#]|$)/i
  for (const path of Object.values(DOCS)) expect(legacyExtension.test(path)).toBe(true)
  expect(isPrecacheable('/index.html')).toBe(true)
})
