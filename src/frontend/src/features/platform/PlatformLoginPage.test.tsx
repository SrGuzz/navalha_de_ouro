import { seedAuthState } from '@/test/auth-fixture'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { PlatformLoginPage } from './PlatformLoginPage'
import { useAuthStore } from '@/store/auth-store'

function stubFetch(ok: boolean) {
  vi.stubGlobal(
    'fetch',
    vi.fn(async () =>
      ok
        ? new Response(
            JSON.stringify({ token: 'tp', user: { id: 1, nome: 'Super', email: 's@x.com', tipo: 'platform_admin' } }),
            { headers: { 'Content-Type': 'application/json' } },
          )
        : new Response(JSON.stringify({ message: 'Acesso negado.' }), {
            status: 422,
            headers: { 'Content-Type': 'application/json' },
          }),
    ),
  )
}

function renderPage() {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  return render(
    <QueryClientProvider client={qc}>
      <MemoryRouter initialEntries={['/platform/login']}>
        <Routes>
          <Route path="/platform/login" element={<PlatformLoginPage />} />
          <Route path="/platform" element={<div>PLATFORM_HOME</div>} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  )
}

describe('PlatformLoginPage', () => {
  beforeEach(() =>
    seedAuthState({ adminToken: null, admin: null, clienteToken: null, cliente: null, platformToken: null, platform: null }),
  )
  afterEach(() => vi.unstubAllGlobals())

  it('faz login e guarda a sessão de platform admin', async () => {
    stubFetch(true)
    const user = userEvent.setup()
    renderPage()

    await user.type(screen.getByLabelText('E-mail'), 's@x.com')
    await user.type(screen.getByLabelText('Senha'), 'senha1234')
    await user.click(screen.getByRole('button', { name: 'Entrar' }))

    await waitFor(() => expect(useAuthStore.getState().platform?.tipo).toBe('platform_admin'))
    expect(useAuthStore.getState().platformToken).toBe('tp')
    expect(await screen.findByText('PLATFORM_HOME')).toBeInTheDocument()
  })

  it('mostra erro e não abre sessão quando inválido', async () => {
    stubFetch(false)
    const user = userEvent.setup()
    renderPage()

    await user.type(screen.getByLabelText('E-mail'), 'x@y.com')
    await user.type(screen.getByLabelText('Senha'), 'errada')
    await user.click(screen.getByRole('button', { name: 'Entrar' }))

    expect(await screen.findByText('Acesso negado.')).toBeInTheDocument()
    expect(useAuthStore.getState().platform).toBeNull()
  })
})
