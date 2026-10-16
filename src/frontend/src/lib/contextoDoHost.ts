import { classifyHost } from './domain'

/**
 * Contexto do Host decidido pelo SERVIDOR. O Laravel (HtmlComSeo) põe no HTML
 * inicial do endereço de uma rede (<slug-da-rede>.<domínio>) a metatag
 *
 *   <meta name="navalha:host-context" content="network" />
 *
 * O navegador não tem como saber, pelo nome, se um subdomínio é de rede ou de
 * barbearia (os dois dividem o mesmo espaço de nomes): o SPA nunca tenta
 * adivinhar pelo endereço, pela query string nem por outra fonte.
 */
export const MARCADOR_DO_HOST = 'navalha:host-context'

function marcadorDeRede(doc: Document): boolean {
  const metas = doc.head?.querySelectorAll<HTMLMetaElement>(`meta[name="${MARCADOR_DO_HOST}"]`)
  // Exatamente um marcador, com o valor exato: qualquer coisa diferente é ignorada.
  return metas?.length === 1 && metas[0].getAttribute('content') === 'network'
}

/**
 * true só quando o servidor marcou este HTML como diretório de rede. Defesa a
 * mais: o domínio-base, o www e o endereço da plataforma nunca viram rede,
 * mesmo com o marcador.
 */
export function ehHostDeRede(doc: Document = document, hostname: string = window.location.hostname): boolean {
  if (!marcadorDeRede(doc)) return false
  return classifyHost(hostname) === 'tenant'
}
