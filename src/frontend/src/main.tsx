import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { RouterProvider } from 'react-router-dom'
import './index.css'
import { router } from '@/app/router'
import { AppProviders } from '@/app/providers'

// Se VITE_API_URL estiver definido, o app consome o backend Laravel real e o
// MSW é desligado. Sem ela (padrão), o MSW intercepta /api/* com dados mock.
const usarApiReal = !!import.meta.env.VITE_API_URL

async function enableMocking() {
  if (usarApiReal) return
  const { worker } = await import('@/mocks/browser')
  return worker.start({ onUnhandledRequest: 'bypass' })
}

enableMocking().then(() => {
  createRoot(document.getElementById('root')!).render(
    <StrictMode>
      <AppProviders>
        <RouterProvider router={router} />
      </AppProviders>
    </StrictMode>,
  )
})
