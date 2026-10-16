import { aplicarHead } from '@/pwa/head'

/**
 * Sem PWA no diretório: tira manifesto/tags de "web app" e desliga qualquer
 * service worker que tenha ficado registrado nesta origem.
 */
export function desligarPwaDaRede(): void {
  aplicarHead('network', false)
  if (typeof navigator === 'undefined' || !navigator.serviceWorker?.getRegistrations) return
  navigator.serviceWorker
    .getRegistrations()
    .then((registros) => Promise.all(registros.map((r) => r.unregister())))
    .catch(() => {})
}
