/**
 * Regras puras do service worker (usadas por src/sw.ts e cobertas no Vitest).
 *
 * O que vai para o Cache Storage: só o shell (index.html), os assets
 * compilados/versionados, fontes e ícones — tudo estático e igual para todas
 * as barbearias. Respostas de API, autenticação, pagamentos e qualquer dado de
 * cliente NUNCA são cacheados: não há rota de runtime cache para eles, e a
 * navegação é network-first sem guardar a resposta.
 *
 * Cada subdomínio é uma origem própria, então o Cache Storage já é isolado por
 * barbearia. Ainda assim, só entram caminhos relativos (nunca URLs absolutas de
 * outra origem) — os testes travam essa regra.
 */

export const CACHE_PREFIX = 'navalha-pwa'
/** Suba quando mudar a estratégia de cache: o activate apaga as versões antigas. */
export const CACHE_VERSION = 'v1'

/** Shell da SPA servido quando a navegação falha por falta de rede. */
export const SHELL_URL = '/index.html'

/** Caminhos que nunca são tratados como navegação da SPA nem vão para o cache. */
// A NavigationRoute testa pathname + search, por isso o fim aceita "?" e "#".
const FIM = '(?=[/?#]|$)'
const CAMINHOS_PROIBIDOS: RegExp[] = [
  /^\/admin\/rede(?=[/?#]|$)/,
  new RegExp(`^/api${FIM}`), // dados do tenant, autenticação, pagamentos, webhooks
  new RegExp(`^/sanctum${FIM}`),
  new RegExp(`^/broadcasting${FIM}`),
  new RegExp(`^/storage${FIM}`),
  new RegExp(`^/up${FIM}`),
  new RegExp(`^/manifest\\.webmanifest${FIM}`), // dinâmico por Host (Laravel)
  new RegExp(`^/sw\\.js${FIM}`),
  new RegExp(`^/mockServiceWorker\\.js${FIM}`), // MSW de desenvolvimento, nunca na PWA
]

/** Denylist da NavigationRoute (workbox): navegações que vão direto à rede. */
export const NAVIGATION_DENYLIST: RegExp[] = [...CAMINHOS_PROIBIDOS, /\/[^/?#]+\.[a-z0-9]+(?=[?#]|$)/i]

function caminho(url: string): string | null {
  // URL absoluta (com esquema ou "//host") nunca entra: só arquivos da origem.
  if (/^[a-z][a-z0-9+.-]*:/i.test(url) || url.startsWith('//')) return null
  const semQuery = url.split(/[?#]/)[0]
  return '/' + semQuery.replace(/^\.?\//, '')
}

/** Uma entrada do manifesto de precache pode ir para o cache? */
export function isPrecacheable(url: string): boolean {
  const p = caminho(url)
  if (p === null) return false
  if (CAMINHOS_PROIBIDOS.some((re) => re.test(p))) return false
  return /\.(html|js|css|woff2|png|svg|ico)$/i.test(p)
}

/** Esta navegação é da SPA (pode cair no shell offline)? */
export function isAppNavigation(url: URL, origin: string): boolean {
  if (url.origin !== origin) return false
  return !NAVIGATION_DENYLIST.some((re) => re.test(url.pathname))
}

/** O cache pertence a esta PWA mas a uma versão antiga (pode ser apagado)? */
export function isStaleCache(name: string): boolean {
  return name.startsWith(CACHE_PREFIX) && !name.endsWith(`-${CACHE_VERSION}`)
}
