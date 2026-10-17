import { StrictMode, Suspense } from 'react'
import { createRoot } from 'react-dom/client'
import { RouterProvider } from 'react-router-dom'
import './index.css'
import { criarRouterDoApp } from '@/app/router'
import { AppProviders } from '@/app/providers'
import { setCurrentPath } from '@/pwa/route-store'
import { aplicarAparenciaLembrada } from '@/lib/aparencia'
import { ehHostDeRede } from '@/lib/contextoDoHost'
import { SiteDaRedeApp } from '@/features/site-da-rede/SiteDaRedeApp'

// Endereço de uma rede (marcado pelo servidor no HTML): só o diretório das
// unidades, com router próprio — sem rotas, sessões, PWA nem dados de barbearia.
const hostDeRede = ehHostDeRede()

// Tema/cor da barbearia antes do primeiro desenho (sem piscar o escuro no site claro).
if (!hostDeRede) aplicarAparenciaLembrada(window.location.pathname)

// MSW (API mockada) só roda no dev server e apenas quando NÃO há backend real.
// Em build de produção (import.meta.env.PROD) nunca mocka — mesmo com
// VITE_API_URL vazio, que é o caso do multi-tenant: as chamadas usam caminho
// relativo (o host atual = subdomínio do tenant), então VITE_API_URL fica vazio
// de propósito e o backend é o Laravel servido no mesmo host.
const usarApiReal = !!import.meta.env.VITE_API_URL

async function enableMocking() {
  if (hostDeRede || import.meta.env.PROD || usarApiReal) return
  const { worker } = await import('@/mocks/browser')
  return worker.start({ onUnhandledRequest: 'bypass' })
}

function montarApp() {
  const router = criarRouterDoApp()
  // Componentes globais da PWA (aviso de atualização) ficam fora do RouterProvider.
  router.subscribe((estado) => setCurrentPath(estado.location.pathname))
  return (
    <StrictMode>
      <AppProviders>
        {/* Telas do painel/plataforma chegam sob demanda (router.tsx): fundo neutro enquanto carregam. */}
        <Suspense fallback={<div className="min-h-screen bg-background" aria-busy="true" />}>
          <RouterProvider router={router} />
        </Suspense>
      </AppProviders>
    </StrictMode>
  )
}

enableMocking().then(() => {
  createRoot(document.getElementById('root')!).render(
    hostDeRede ? (
      <StrictMode>
        <SiteDaRedeApp />
      </StrictMode>
    ) : (
      montarApp()
    ),
  )
})
