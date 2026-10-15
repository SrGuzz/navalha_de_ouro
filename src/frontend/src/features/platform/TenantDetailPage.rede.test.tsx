import { describe, expect, it, vi } from 'vitest'
import { render, screen } from '@testing-library/react'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import type { TenantDetail } from './api'
import { TenantDetailPage } from './TenantDetailPage'

function detalhe(id: string): TenantDetail {
  const redes: Record<string, TenantDetail['organization']> = {
    matriz: { id: 'r1', nome: 'Rede Premium', matriz: true },
    filial: { id: 'r1', nome: 'Rede Premium', matriz: false },
    sozinha: null,
  }
  return {
    id, nome: `Barbearia ${id}`, slug: null, subdomain: id, status: 'active',
    timezone: 'America/Sao_Paulo', whatsappMode: 'platform', saasPlanId: null, criadoEm: null,
    domainProvisioning: null, onlinePaymentEnabled: false, subscription: null,
    usage: { users: { used: 1, limit: 1 }, barbers: { used: 0, limit: 1 }, whatsapp_messages: { used: 0, limit: 0 } },
    // Resposta de backend anterior à rede não traz o campo.
    ...(id in redes ? { organization: redes[id] } : {}),
  }
}

vi.mock('./api', () => ({
  getTenant: vi.fn(async (id: string) => detalhe(id)),
  listPlans: vi.fn(async () => []),
  getTenantBilling: vi.fn(async () => ({ invoices: [] })),
  suspendTenant: vi.fn(),
  activateTenant: vi.fn(),
  changeTenantPlan: vi.fn(),
  subscribeTenantPlan: vi.fn(),
  grantTrial: vi.fn(),
  retryTenantProvisioning: vi.fn(),
  setContractedPrice: vi.fn(),
  createExtraInvoice: vi.fn(),
  cancelExtraInvoice: vi.fn(),
}))

function renderPage(id: string) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  return render(
    <QueryClientProvider client={qc}>
      <MemoryRouter initialEntries={[`/platform/tenants/${id}`]}>
        <Routes>
          <Route path="/platform/tenants/:id" element={<TenantDetailPage />} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  )
}

describe('TenantDetailPage — rede da barbearia', () => {
  it('matriz aponta para a rede e diz que é a matriz', async () => {
    renderPage('matriz')
    const link = await screen.findByRole('link', { name: 'Rede Premium (matriz)' })
    expect(link).toHaveAttribute('href', '/platform/redes/r1')
  })

  it('filial aponta para a rede sem marcar matriz', async () => {
    renderPage('filial')
    expect(await screen.findByRole('link', { name: 'Rede Premium' })).toHaveAttribute('href', '/platform/redes/r1')
  })

  it('sem rede aparece como independente', async () => {
    renderPage('sozinha')
    expect(await screen.findByText('Independente')).toBeInTheDocument()
  })

  it('backend sem o campo também aparece como independente', async () => {
    renderPage('antiga')
    expect(await screen.findByText('Independente')).toBeInTheDocument()
    expect(screen.queryByRole('link', { name: /Rede Premium/ })).not.toBeInTheDocument()
  })
})
