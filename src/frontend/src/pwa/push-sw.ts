/** Regras puras do service worker para as notificações do app (testáveis). */

export interface NotificacaoRecebida {
  title: string
  body: string
  url: string
  tag: string | null
}

/** Lê o JSON que o backend manda; ignora qualquer coisa fora do formato. */
export function lerNotificacao(texto: string | undefined | null): NotificacaoRecebida | null {
  if (!texto) return null
  try {
    const d = JSON.parse(texto) as Partial<Record<keyof NotificacaoRecebida, unknown>>
    if (typeof d.title !== 'string' || !d.title.trim()) return null
    return {
      title: d.title,
      body: typeof d.body === 'string' ? d.body : '',
      url: typeof d.url === 'string' ? d.url : '/',
      tag: typeof d.tag === 'string' ? d.tag : null,
    }
  } catch {
    return null
  }
}

/** Só caminhos deste app: um endereço de outro site vira a página inicial. */
export function destinoDaNotificacao(url: unknown, origem: string): string {
  if (typeof url !== 'string' || !url.startsWith('/') || url.startsWith('//')) return `${origem}/`
  const destino = new URL(url, origem)
  return destino.origin === origem ? destino.href : `${origem}/`
}
