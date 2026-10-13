import { StrictMode, Suspense } from 'react'
import { createRoot } from 'react-dom/client'
import { RouterProvider } from 'react-router-dom'
import './index.css'
import { router } from '@/app/router'
import { AppProviders } from '@/app/providers'
import { setCurrentPath } from '@/pwa/route-store'
import { aplicarAparenciaLembrada } from '@/lib/aparencia'

// Tema/cor da barbearia antes do primeiro desenho (sem piscar o escuro no site claro).
aplicarAparenciaLembrada(window.location.pathname)

// MSW (API mockada) só roda no dev server e apenas quando NÃO há backend real.
// Em build de produção (import.meta.env.PROD) nunca mocka — mesmo com
// VITE_API_URL vazio, que é o caso do multi-tenant: as chamadas usam caminho
// relativo (o host atual = subdomínio do tenant), então VITE_API_URL fica vazio
// de propósito e o backend é o Laravel servido no mesmo host.
const usarApiReal = !!import.meta.env.VITE_API_URL

async function enableMocking() {
  if (import.meta.env.PROD || usarApiReal) return
  const { worker } = await import('@/mocks/browser')
  return worker.start({ onUnhandledRequest: 'bypass' })
}

// Componentes globais da PWA (aviso de atualização) ficam fora do RouterProvider.
router.subscribe((estado) => setCurrentPath(estado.location.pathname))

enableMocking().then(() => {
  createRoot(document.getElementById('root')!).render(
    <StrictMode>
      <AppProviders>
        {/* Telas do painel/plataforma chegam sob demanda (router.tsx): fundo neutro enquanto carregam. */}
        <Suspense fallback={<div className="min-h-screen bg-background" aria-busy="true" />}>
          <RouterProvider router={router} />
        </Suspense>
      </AppProviders>
    </StrictMode>,
  )
})
