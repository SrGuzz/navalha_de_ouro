import { isApexDomain, isPlatformDomain } from '@/lib/domain'
import { ehHostDeRede } from '@/lib/contextoDoHost'
import { definirTituloPadrao } from '@/lib/seo'

/**
 * Metadados do <head> por Host. O manifesto (/manifest.webmanifest) é gerado
 * pelo Laravel conforme o subdomínio; aqui só ligamos o link a ele e ajustamos
 * título, cor e as tags do iOS. O site institucional e o diretório de uma rede
 * não recebem manifesto nem as tags de "web app" — não são instaláveis.
 */

export type PwaContexto = 'corporate' | 'platform' | 'tenant' | 'network'

/** Contextos sem PWA: sem manifesto, service worker nem convite de instalação. */
export function contextoInstalavel(contexto: PwaContexto): boolean {
  return contexto === 'platform' || contexto === 'tenant'
}

export const COR_TEMA = '#101010'
export const NOME_PLATAFORMA = 'AW Code — Administração'
export const NOME_CURTO_PLATAFORMA = 'AW Admin'
/** Ícones compartilhados; quando houver marca por barbearia, troque aqui. */
export const APPLE_TOUCH_ICON = '/apple-touch-icon-180x180.png?v=navalha-grade-2'

export function contextoAtual(): PwaContexto {
  // Marcador do servidor (nunca o nome do Host): ver lib/contextoDoHost.
  if (ehHostDeRede()) return 'network'
  if (isApexDomain()) return 'corporate'
  if (isPlatformDomain()) return 'platform'
  return 'tenant'
}

function meta(nome: string, conteudo: string | null): void {
  let el = document.head.querySelector<HTMLMetaElement>(`meta[name="${nome}"]`)
  if (conteudo === null) {
    el?.remove()
    return
  }
  if (!el) {
    el = document.createElement('meta')
    el.name = nome
    document.head.appendChild(el)
  }
  el.content = conteudo
}

function link(rel: string, href: string | null): void {
  let el = document.head.querySelector<HTMLLinkElement>(`link[rel="${rel}"]`)
  if (href === null) {
    el?.remove()
    return
  }
  if (!el) {
    el = document.createElement('link')
    el.rel = rel
    document.head.appendChild(el)
  }
  el.href = href
}

export function aplicarHead(contexto: PwaContexto, manifestoHabilitado: boolean): void {
  meta('theme-color', COR_TEMA)

  if (!contextoInstalavel(contexto)) {
    link('manifest', null)
    meta('apple-mobile-web-app-capable', null)
    meta('mobile-web-app-capable', null)
    meta('apple-mobile-web-app-title', null)
    meta('apple-mobile-web-app-status-bar-style', null)
    return
  }

  meta('apple-mobile-web-app-capable', 'yes')
  meta('mobile-web-app-capable', 'yes')
  meta('apple-mobile-web-app-status-bar-style', 'black')
  link('apple-touch-icon', APPLE_TOUCH_ICON)
  // Em `npm run dev` o Vite não tem o endpoint do Laravel: sem link.
  link('manifest', manifestoHabilitado ? '/manifest.webmanifest' : null)

  if (contexto === 'platform') {
    document.title = NOME_PLATAFORMA
    meta('apple-mobile-web-app-title', NOME_CURTO_PLATAFORMA)
  }
}

/** Nome real da barbearia no título da aba e no ícone do iOS. */
export function aplicarMarcaDaBarbearia(nome: string): void {
  const limpo = nome.trim()
  if (!limpo) return
  // As páginas públicas (início, serviços, planos) põem o próprio título; o
  // nome da barbearia vale no painel e nas demais telas.
  definirTituloPadrao(limpo)
  meta('apple-mobile-web-app-title', limpo)
}
