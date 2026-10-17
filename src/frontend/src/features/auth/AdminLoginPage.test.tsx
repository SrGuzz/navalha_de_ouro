import { seedAuthState } from '@/test/auth-fixture'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { AdminLoginPage } from './AdminLoginPage'
import { useAuthStore } from '@/store/auth-store'

function stubFetch(ok: boolean) {
  vi.stubGlobal(
    'fetch',
    vi.fn(async () =>
      ok
        ? new Response(
            JSON.stringify({ token: 'ta', user: { id: 1, nome: 'Ricardo', email: 'r@x.com', perfil: 'dono' } }),
            { headers: { 'Content-Type': 'application/json' } },
          )
        : new Response(JSON.stringify({ message: 'Credenciais inválidas.' }), {
            status: 422,
            headers: { 'Content-Type': 'application/json' },
          }),
    ),
  )
}

function renderPage(initial = '/admin/login') {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  return render(
    <QueryClientProvider client={qc}>
      <MemoryRouter initialEntries={[initial]}>
        <Routes>
          <Route path="/admin/login" element={<AdminLoginPage />} />
          <Route path="/admin" element={<div>PAINEL_HOME</div>} />
          <Route path="/admin/agenda" element={<div>PAINEL_AGENDA</div>} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  )
}

describe('AdminLoginPage', () => {
  beforeEach(() =>
    seedAuthState({ adminToken: null, admin: null, clienteToken: null, cliente: null, platformToken: null, platform: null }),
  )
  afterEach(() => vi.unstubAllGlobals())

  it('começa com os campos vazios (sem credenciais de demonstração)', () => {
    stubFetch(true)
    renderPage()
    expect(screen.getByLabelText('E-mail')).toHaveValue('')
    expect(screen.getByLabelText('Senha')).toHaveValue('')
  })

  it('explica quando a conta Google não tem acesso a este painel', () => {
    stubFetch(true)
    renderPage('/admin/login?erro=google_sem_conta')
    expect(screen.getByText(/Esta conta Google não tem acesso ao painel desta barbearia/)).toBeInTheDocument()
  })

  it('faz login, guarda a sessão do admin e respeita o redirect', async () => {
    stubFetch(true)
    const user = userEvent.setup()
    renderPage('/admin/login?redirect=/admin/agenda')

    await user.click(screen.getByRole('button', { name: 'Entrar' }))

    await waitFor(() => expect(useAuthStore.getState().admin?.perfil).toBe('dono'))
    expect(useAuthStore.getState().adminToken).toBe('ta')
    expect(await screen.findByText('PAINEL_AGENDA')).toBeInTheDocument()
  })

  it('oferece o link "Esqueci minha senha" apontando para a recuperação do painel', () => {
    stubFetch(true)
    renderPage()
    expect(screen.getByRole('link', { name: 'Esqueci minha senha' })).toHaveAttribute('href', '/admin/recuperar-senha')
  })

  it('mostra o erro do backend e não abre sessão quando inválido', async () => {
    stubFetch(false)
    const user = userEvent.setup()
    renderPage()

    await user.clear(screen.getByLabelText('E-mail'))
    await user.type(screen.getByLabelText('E-mail'), 'x@y.com')
    await user.click(screen.getByRole('button', { name: 'Entrar' }))

    expect(await screen.findByText('Credenciais inválidas.')).toBeInTheDocument()
    expect(useAuthStore.getState().admin).toBeNull()
  })
})
