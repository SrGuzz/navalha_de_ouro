/**
 * Detecção do domínio RAIZ (apex, sem subdomínio). No apex não há tenant — o app
 * mostra a landing da plataforma; nos subdomínios (`<barbearia>.dominio`) mostra
 * o site do tenant. O domínio-base vem de `VITE_TENANT_DOMAIN` (mesmo usado no
 * onboarding). Em dev/preview (localhost, sem subdomínio real) pode-se forçar a
 * landing com `?landing` na URL.
 */
const TENANT_DOMAIN = (import.meta.env.VITE_TENANT_DOMAIN as string | undefined)?.toLowerCase()

export function isApexDomain(): boolean {
  if (typeof window === 'undefined') return false

  // Atalho de preview: ?landing renderiza a landing mesmo em localhost.
  try {
    if (new URLSearchParams(window.location.search).has('landing')) return true
  } catch {
    // ignore
  }

  if (!TENANT_DOMAIN) return false

  const host = window.location.hostname.toLowerCase()
  return host === TENANT_DOMAIN || host === `www.${TENANT_DOMAIN}`
}
