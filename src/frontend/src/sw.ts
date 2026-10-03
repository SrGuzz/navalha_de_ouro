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
 */
import { cleanupOutdatedCaches, matchPrecache, precacheAndRoute, type PrecacheEntry } from 'workbox-precaching'
import { NavigationRoute, registerRoute } from 'workbox-routing'
import { setCacheNameDetails } from 'workbox-core'
import { CACHE_PREFIX, CACHE_VERSION, NAVIGATION_DENYLIST, SHELL_URL, isPrecacheable, isStaleCache } from './pwa/sw-rules'

declare let self: ServiceWorkerGlobalScope & { __WB_MANIFEST: Array<PrecacheEntry | string> }

setCacheNameDetails({ prefix: CACHE_PREFIX, suffix: CACHE_VERSION })

// Filtro de segurança extra sobre o que o build injetou.
const entradas = self.__WB_MANIFEST.filter((e) => isPrecacheable(typeof e === 'string' ? e : e.url))
precacheAndRoute(entradas)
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
