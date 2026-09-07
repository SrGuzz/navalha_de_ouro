import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router-dom'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { AdminTopbar } from '@/app/layouts/AdminTopbar'
import { PlatformSidebar } from '@/app/layouts/PlatformSidebar'
import { ClienteLoginPage } from '@/features/auth/ClienteLoginPage'
import { AdminLoginPage } from '@/features/auth/AdminLoginPage'
import { PlatformLoginPage } from '@/features/platform/PlatformLoginPage'
import { useAuthStore } from '@/store/auth-store'

// Radix (DropdownMenu) precisa destes no jsdom.
beforeEach(() => {
  Element.prototype.hasPointerCapture = vi.fn() as unknown as Element['hasPointerCapture']
  Element.prototype.scrollIntoView = vi.fn() as unknown as Element['scrollIntoView']
})

function limpar() {
  useAuthStore.setState({
    adminToken: null, admin: null, clienteToken: null, cliente: null, platformToken: null, platform: null,
  })
}

/**
 * AUDITORIA CRÍTICA — isolamento de cache entre sessões/tenants.
 * As query keys NÃO são tenant-scoped (['servicos'], ['clientes']…) e o
 * QueryClient é singleton. Logo, o logout DEVE limpar o cache; senão dados do
 * tenant/sessão anterior sobrevivem para a próxima sessão (mesmo que só durante
 * o loading).
 */
describe('Isolamento de cache entre sessões/tenants', () => {
  beforeEach(limpar)
  afterEach(limpar)

  it('logout do admin limpa todo o cache tenant-scoped', async () => {
    useAuthStore.setState({ adminToken: 't', admin: { id: 1, nome: 'Camila Duarte', email: 'c@x.com', perfil: 'recepcao' } })
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } })
    qc.setQueryData(['servicos'], [{ id: 's1', nome: 'Corte do Tenant A' }])
    qc.setQueryData(['clientes'], [{ id: 'c1', nome: 'Cliente A' }])
    qc.setQueryData(['agendamentos', '2099-01-01'], [{ id: 'a1' }])
    qc.setQueryData(['config-agendamento'], { slotMinutes: 30 })

    const user = userEvent.setup()
    render(
      <QueryClientProvider client={qc}>
        <MemoryRouter>
          <AdminTopbar />
        </MemoryRouter>
      </QueryClientProvider>,
    )

    expect(qc.getQueryData(['servicos'])).toBeTruthy()
    await user.click(screen.getByRole('button', { name: /Camila Duarte/ }))
    await user.click(await screen.findByText('Sair da conta'))

    // O logout (qc.clear) apaga os dados do tenant. O topbar mantém a própria
    // query de notificações montada — mas ela fica SEM dado (limpa e desabilitada
    // sem sessão), então nenhum dado do tenant/sessão anterior sobrevive.
    await waitFor(() => {
      expect(qc.getQueryData(['servicos'])).toBeUndefined()
      expect(qc.getQueryData(['clientes'])).toBeUndefined()
      expect(qc.getQueryData(['agendamentos', '2099-01-01'])).toBeUndefined()
      expect(qc.getQueryData(['config-agendamento'])).toBeUndefined()
    })
    expect(qc.getQueryCache().getAll().every((q) => q.state.data === undefined)).toBe(true)
  })

  it('logout do platform admin limpa o cache', async () => {
    useAuthStore.setState({ platformToken: 't', platform: { id: 1, nome: 'Super', email: 's@x.com', tipo: 'platform_admin' } })
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } })
    qc.setQueryData(['platform', 'tenants'], [{ id: 'A' }])

    const user = userEvent.setup()
    render(
      <QueryClientProvider client={qc}>
        <MemoryRouter>
          <PlatformSidebar />
        </MemoryRouter>
      </QueryClientProvider>,
    )

    await user.click(screen.getByRole('button', { name: 'Sair' }))

    await waitFor(() => expect(qc.getQueryCache().getAll()).toHaveLength(0))
  })

  // --- Login-clears: garantia forte de que a sessão que ENTRA começa limpa ---
  // (o cache do Tenant A não pode aparecer para o Tenant B, nem durante loading).

  function stubLogin(body: unknown) {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => new Response(JSON.stringify(body), { headers: { 'Content-Type': 'application/json' } })),
    )
  }

  it('login do cliente (Tenant B) começa com cache limpo — nenhum dado do A', async () => {
    stubLogin({ token: 'tB', cliente: { id: 'cB', nome: 'Cliente B', telefone: '(11) 90000-0000', clienteDesde: '2024-01-01', visitas: 0, faltas: 0, fidelidadeSelos: 0, creditos: 0 } })
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } })
    qc.setQueryData(['servicos'], [{ id: 's1', nome: 'Corte do Tenant A' }])
    const user = userEvent.setup()
    render(
      <QueryClientProvider client={qc}>
        <MemoryRouter initialEntries={['/login']}>
          <ClienteLoginPage />
        </MemoryRouter>
      </QueryClientProvider>,
    )
    await user.type(screen.getByLabelText('E-mail ou telefone'), 'b@x.com')
    await user.type(screen.getByLabelText('Senha'), 'senha1234')
    await user.click(screen.getByRole('button', { name: 'Entrar' }))

    await waitFor(() => expect(qc.getQueryData(['servicos'])).toBeUndefined())
    vi.unstubAllGlobals()
  })

  it('login do admin começa com cache limpo', async () => {
    stubLogin({ token: 'tB', user: { id: 2, nome: 'Dono B', email: 'b@x.com', perfil: 'dono' } })
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } })
    qc.setQueryData(['clientes'], [{ id: 'cA', nome: 'Cliente do Tenant A' }])
    const user = userEvent.setup()
    render(
      <QueryClientProvider client={qc}>
        <MemoryRouter initialEntries={['/admin/login']}>
          <AdminLoginPage />
        </MemoryRouter>
      </QueryClientProvider>,
    )
    await user.click(screen.getByRole('button', { name: 'Entrar' }))

    await waitFor(() => expect(qc.getQueryData(['clientes'])).toBeUndefined())
    vi.unstubAllGlobals()
  })

  it('login do platform admin começa com cache limpo', async () => {
    stubLogin({ token: 'tp', user: { id: 1, nome: 'Super', email: 's@x.com', tipo: 'platform_admin' } })
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } })
    qc.setQueryData(['platform', 'tenants'], [{ id: 'A' }])
    const user = userEvent.setup()
    render(
      <QueryClientProvider client={qc}>
        <MemoryRouter initialEntries={['/platform/login']}>
          <PlatformLoginPage />
        </MemoryRouter>
      </QueryClientProvider>,
    )
    await user.type(screen.getByLabelText('E-mail'), 's@x.com')
    await user.type(screen.getByLabelText('Senha'), 'senha1234')
    await user.click(screen.getByRole('button', { name: 'Entrar' }))

    await waitFor(() => expect(qc.getQueryData(['platform', 'tenants'])).toBeUndefined())
    vi.unstubAllGlobals()
  })
})
