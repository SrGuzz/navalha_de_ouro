/**
 * Classificação de hosts da aplicação:
 *
 *   dominio / www.dominio   → site institucional da AW Code
 *   app.dominio             → painel administrativo da plataforma
 *   <barbearia>.dominio     → site e painel da barbearia
 *
 * Em dev/preview (localhost, sem subdomínio real) pode-se forçar a landing com
 * `?landing` na URL.
 */
const TENANT_DOMAIN = (import.meta.env.VITE_TENANT_DOMAIN as string | undefined)?.toLowerCase()
const PLATFORM_SUBDOMAIN = (
  (import.meta.env.VITE_PLATFORM_SUBDOMAIN as string | undefined) ?? 'app'
).toLowerCase()

export type DomainContext = 'corporate' | 'platform' | 'tenant'

export function classifyHost(hostname: string, tenantDomain = TENANT_DOMAIN): DomainContext {
  const host = hostname.toLowerCase().replace(/\.$/, '')
  const domain = tenantDomain?.toLowerCase().replace(/\.$/, '')

  // Localhost e previews continuam no fluxo de tenant usado no desenvolvimento.
  if (!domain) return 'tenant'

  if (host === domain || host === `www.${domain}`) return 'corporate'
  if (host === `${PLATFORM_SUBDOMAIN}.${domain}`) return 'platform'

  return 'tenant'
}

export function isApexDomain(): boolean {
  if (typeof window === 'undefined') return false

  // Atalho de preview: ?landing renderiza a landing mesmo em localhost.
  try {
    if (new URLSearchParams(window.location.search).has('landing')) return true
  } catch {
    // ignore
  }

  if (!TENANT_DOMAIN) return false

  return classifyHost(window.location.hostname) === 'corporate'
}

export function isPlatformDomain(): boolean {
  if (typeof window === 'undefined') return false
  return classifyHost(window.location.hostname) === 'platform'
}

export function platformUrl(path = '/platform'): string {
  const normalizedPath = path.startsWith('/') ? path : `/${path}`

  if (!TENANT_DOMAIN || typeof window === 'undefined') return normalizedPath

  return `${window.location.protocol}//${PLATFORM_SUBDOMAIN}.${TENANT_DOMAIN}${normalizedPath}`
}
