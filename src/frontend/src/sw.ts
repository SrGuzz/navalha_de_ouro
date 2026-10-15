/// <reference lib="webworker" />
/**
 * Service worker da PWA (vite-plugin-pwa, estratégia injectManifest).
 *
 * - Precache: só o shell, assets compilados (com hash), fontes e ícones.
 *   Servidos cache-first pelo workbox.
 * - Navegação da SPA: network-first; sem rede, devolve o shell precacheado.
 *   A resposta da rede NÃO é guardada.
 * - Nada de runtime cache: /api, autenticação, Firebase, Google, Maps, Asaas,
 *   PIX, cartão e webhooks vão sempre direto à rede. Requisições não-GET e com
 *   Authorization nunca passam pelo cache.
 * - Sem background sync: nenhuma ação é enfileirada para reenvio.
 * - Atualização só por mensagem (SKIP_WAITING) depois da confirmação do usuário.
 * - Notificações do app (Web Push): mostra a notificação e, ao tocar, abre a
 *   tela dela numa janela deste app. O conteúdo chega cifrado e não é guardado.
 */
import { cleanupOutdatedCaches, matchPrecache, precacheAndRoute, type PrecacheEntry } from 'workbox-precaching'
import { NavigationRoute, registerRoute } from 'workbox-routing'
import { setCacheNameDetails } from 'workbox-core'
import { CACHE_PREFIX, CACHE_VERSION, NAVIGATION_DENYLIST, SHELL_URL, isPrecacheable, isStaleCache } from './pwa/sw-rules'
import { destinoDaNotificacao, lerNotificacao } from './pwa/push-sw'

declare let self: ServiceWorkerGlobalScope & { __WB_MANIFEST: Array<PrecacheEntry | string> }

setCacheNameDetails({ prefix: CACHE_PREFIX, suffix: CACHE_VERSION })

// Filtro de segurança extra sobre o que o build injetou.
const entradas = self.__WB_MANIFEST.filter((e) => isPrecacheable(typeof e === 'string' ? e : e.url))
// A revisão do conteúdo continua no precache do Workbox; `v` identifica a
// marca para caches externos. Só arquivos estáticos filtrados acima casam.
precacheAndRoute(entradas, { ignoreURLParametersMatching: [/^utm_/, /^fbclid$/, /^v$/] })
cleanupOutdatedCaches()

const OFFLINE_SEM_SHELL = new Response(
  '<!doctype html><meta charset="utf-8"><title>Sem conexão</title><p>Sem conexão com a internet. Tente novamente quando a conexão voltar.</p>',
  { status: 503, headers: { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' } },
)

registerRoute(
  new NavigationRoute(
    async ({ request }) => {
      try {
        return await fetch(request)
      } catch {
        return (await matchPrecache(SHELL_URL)) ?? OFFLINE_SEM_SHELL.clone()
      }
    },
    { denylist: NAVIGATION_DENYLIST },
  ),
)

self.addEventListener('message', (event) => {
  if ((event.data as { type?: string } | null)?.type === 'SKIP_WAITING') void self.skipWaiting()
})

// Apaga caches desta PWA de versões anteriores (CACHE_VERSION).
self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then((nomes) => Promise.all(nomes.filter(isStaleCache).map((nome) => caches.delete(nome)))),
  )
})

// Notificação do app (Web Push).
self.addEventListener('push', (event) => {
  const n = lerNotificacao(event.data?.text())
  if (!n) return
  event.waitUntil(
    self.registration.showNotification(n.title, {
      body: n.body,
      tag: n.tag ?? undefined,
      icon: '/pwa-192x192.png?v=navalha-grade-2',
      data: { url: n.url },
    }),
  )
})

// Toque na notificação: reaproveita uma janela aberta deste app ou abre uma nova.
self.addEventListener('notificationclick', (event) => {
  event.notification.close()
  const destino = destinoDaNotificacao((event.notification.data as { url?: unknown } | null)?.url, self.location.origin)
  event.waitUntil(
    (async () => {
      const janelas = await self.clients.matchAll({ type: 'window', includeUncontrolled: true })
      const aberta = janelas.find((c) => new URL(c.url).origin === self.location.origin)
      if (aberta) {
        await aberta.focus()
        await aberta.navigate(destino).catch(() => self.clients.openWindow(destino))
        return
      }
      await self.clients.openWindow(destino)
    })(),
  )
})
