import { afterEach, describe, expect, it, vi } from 'vitest'
import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { Link, MemoryRouter, Route, Routes } from 'react-router-dom'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import type { TenantDetail } from './api'
import { TenantDetailPage } from './TenantDetailPage'

function detail(id: string): TenantDetail {
  return {
    id,
    nome: id === 'A' ? 'Barbearia A' : 'Barbearia B',
    slug: null,
    subdomain: id.toLowerCase(),
    status: 'active',
    timezone: 'America/Sao_Paulo',
    whatsappMode: 'platform',
    saasPlanId: null,
    criadoEm: null,
    domainProvisioning: null,
    onlinePaymentEnabled: false,
    subscription: null,
    usage: {
      users: { used: 1, limit: 5 },
      barbers: { used: 1, limit: 3 },
      whatsapp_messages: { used: 0, limit: 100 },
    },
  }
}

const getTenant = vi.fn(async (id: string) => detail(id))

vi.mock('./api', () => ({
  getTenant: (id: string) => getTenant(id),
  listPlans: vi.fn(async () => []),
  getTenantBilling: vi.fn(async () => ({ invoices: [] })),
  suspendTenant: vi.fn(),
  activateTenant: vi.fn(),
  changeTenantPlan: vi.fn(),
  subscribeTenantPlan: vi.fn(),
  grantTrial: vi.fn(),
}))

/**
 * Multi-tenancy (Fase 5): a única superfície do MESMO origin que mostra dados de
 * vários tenants é o platform admin. A query key inclui o :id
 * (['platform','tenant', id]); trocar de tenant NÃO pode mostrar o cache do
 * anterior.
 */
describe('TenantDetailPage — isolamento entre tenants', () => {
  afterEach(() => {
    vi.clearAllMocks()
  })

  it('ao trocar o :id, mostra o tenant novo e nunca o cache do anterior', async () => {
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } })
    const user = userEvent.setup()

    render(
      <QueryClientProvider client={qc}>
        <MemoryRouter initialEntries={['/platform/tenants/A']}>
          <Link to="/platform/tenants/B">irB</Link>
          <Routes>
            <Route path="/platform/tenants/:id" element={<TenantDetailPage />} />
          </Routes>
        </MemoryRouter>
      </QueryClientProvider>,
    )

    expect(await screen.findByText('Barbearia A')).toBeInTheDocument()

    await user.click(screen.getByText('irB'))

    expect(await screen.findByText('Barbearia B')).toBeInTheDocument()
    await waitFor(() => expect(screen.queryByText('Barbearia A')).not.toBeInTheDocument())
    // Cada tenant foi buscado pela sua própria chave.
    expect(getTenant).toHaveBeenCalledWith('A')
    expect(getTenant).toHaveBeenCalledWith('B')
  })
})
