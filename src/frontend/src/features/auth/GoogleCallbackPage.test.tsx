import { seedAuthState } from '@/test/auth-fixture'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { render, screen, waitFor } from '@testing-library/react'
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { GoogleCallbackPage } from './GoogleCallbackPage'
import { useAuthStore } from '@/store/auth-store'

function CurrentLocation() {
  const location = useLocation()
  return <div>{location.pathname + location.search}</div>
}

describe('GoogleCallbackPage', () => {
  beforeEach(() => {
    seedAuthState({ clienteToken: null, cliente: null })
    window.history.replaceState(null, '', '/login/google#token=segredo-oauth')
  })

  afterEach(() => {
    vi.unstubAllGlobals()
    window.history.replaceState(null, '', '/')
  })

  it('consome o token do fragmento e o remove imediatamente da URL', async () => {
    const fetchMock = vi.fn(async (_input: RequestInfo | URL, init?: RequestInit) => {
      expect(new Headers(init?.headers).get('Authorization')).toBe('Bearer segredo-oauth')

      return new Response(JSON.stringify({
        id: 'c1', nome: 'Cliente Google', email: 'cliente@example.com',
        telefone: null, clienteDesde: '2026-01-01', visitas: 0, faltas: 0,
        fidelidadeSelos: 0, creditos: 0, telefoneVerificado: false,
      }), { headers: { 'Content-Type': 'application/json' } })
    })
    vi.stubGlobal('fetch', fetchMock)

    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
    render(
      <QueryClientProvider client={client}>
        <MemoryRouter initialEntries={['/login/google']}>
          <Routes>
            <Route path="/login/google" element={<GoogleCallbackPage />} />
            <Route path="/conta" element={<CurrentLocation />} />
          </Routes>
        </MemoryRouter>
      </QueryClientProvider>,
    )

    expect(window.location.hash).toBe('')
    await waitFor(() => expect(useAuthStore.getState().clienteToken).toBe('segredo-oauth'))
    expect(fetchMock).toHaveBeenCalledOnce()
    expect(await screen.findByText('/conta?completar=telefone')).toBeInTheDocument()
  })
})
