import { useEffect, useState } from 'react'
import { QueryClientProvider } from '@tanstack/react-query'
import { RouterProvider, createBrowserRouter } from 'react-router-dom'
import { desligarPwaDaRede } from './pwa'
import { criarQueryClientDaRede, rotasDoSiteDaRede } from './rotas'

/**
 * App do endereço de uma rede (escolhido em main.tsx pelo marcador do servidor):
 * router e dados próprios, sem os providers, guards e PWA das barbearias.
 */
export function SiteDaRedeApp() {
  const [queryClient] = useState(criarQueryClientDaRede)
  const [router] = useState(() => createBrowserRouter(rotasDoSiteDaRede))

  useEffect(desligarPwaDaRede, [])

  return (
    <QueryClientProvider client={queryClient}>
      <RouterProvider router={router} />
    </QueryClientProvider>
  )
}
