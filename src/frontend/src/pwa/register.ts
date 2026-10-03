/**
 * Registro do service worker (vite-plugin-pwa, modo "prompt"). Nada recarrega
 * sozinho: quando há versão nova, `onNeedRefresh` avisa a interface e a troca
 * só acontece quando a pessoa confirma (`update(true)`).
 *
 * Desligado no `npm run dev` para não disputar o escopo "/" com o MSW
 * (public/mockServiceWorker.js). Para testar localmente use o build
 * (`npm run build && npm run preview`) ou VITE_PWA_DEV=true.
 */

export type AtualizarSw = (recarregar?: boolean) => Promise<void>

const UMA_HORA = 60 * 60 * 1000

export function pwaHabilitadaNoBuild(): boolean {
  return import.meta.env.PROD || import.meta.env.VITE_PWA_DEV === 'true'
}

export async function registrarServiceWorker(eventos: { onNovaVersao: () => void }): Promise<AtualizarSw | null> {
  if (typeof navigator === 'undefined' || !('serviceWorker' in navigator)) return null

  const { registerSW } = await import('virtual:pwa-register')
  return registerSW({
    immediate: true,
    onNeedRefresh: eventos.onNovaVersao,
    onRegisteredSW(_url, registro) {
      // Procura versão nova de hora em hora (só com rede); a troca continua
      // dependendo da confirmação do usuário.
      if (!registro) return
      setInterval(() => {
        if (navigator.onLine) registro.update().catch(() => {})
      }, UMA_HORA)
    },
    onRegisterError() {
      // Sem service worker o app continua funcionando online normalmente.
    },
  })
}
