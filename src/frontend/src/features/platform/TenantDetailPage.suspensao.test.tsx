import { beforeEach, describe, expect, it, vi } from 'vitest'
import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import type { TenantDetail } from './api'
import { TenantDetailPage } from './TenantDetailPage'

const h = vi.hoisted(() => ({
  status: 'active' as 'active' | 'suspended',
  suspendTenant: vi.fn(),
  activateTenant: vi.fn(),
}))

function detalhe(): TenantDetail {
  return {
    id: 'awcode', nome: 'AW Code', slug: null, subdomain: 'awcode', status: h.status,
    timezone: 'America/Sao_Paulo', whatsappMode: 'platform', saasPlanId: null, criadoEm: null,
    domainProvisioning: null, onlinePaymentEnabled: false, subscription: null,
    usage: { users: { used: 1, limit: 1 }, barbers: { used: 0, limit: 1 }, whatsapp_messages: { used: 0, limit: 0 } },
  }
}

vi.mock('./api', () => ({
  getTenant: vi.fn(async () => detalhe()),
  listPlans: vi.fn(async () => []),
  getTenantBilling: vi.fn(async () => ({ invoices: [] })),
  suspendTenant: h.suspendTenant,
  activateTenant: h.activateTenant,
  changeTenantPlan: vi.fn(),
  subscribeTenantPlan: vi.fn(),
  grantTrial: vi.fn(),
  retryTenantProvisioning: vi.fn(),
}))

function renderPage() {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  return render(
    <QueryClientProvider client={qc}>
      <MemoryRouter initialEntries={['/platform/tenants/awcode']}>
        <Routes>
          <Route path="/platform/tenants/:id" element={<TenantDetailPage />} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  )
}

beforeEach(() => {
  h.status = 'active'
  h.suspendTenant.mockReset()
  h.activateTenant.mockReset()
})

describe('TenantDetailPage — suspensão', () => {
  it('suspende pelo modal (sem confirm nativo), com motivo e carregando até o servidor responder', async () => {
    const confirmNativo = vi.spyOn(window, 'confirm')
    let liberar!: () => void
    h.suspendTenant.mockImplementation(
      () => new Promise((r) => (liberar = () => { h.status = 'suspended'; r(detalhe()) })),
    )
    const user = userEvent.setup()
    renderPage()

    await user.click(await screen.findByRole('button', { name: /Suspender tenant/ }))
    const modal = await screen.findByRole('dialog', { name: 'Suspender AW Code?' })
    expect(confirmNativo).not.toHaveBeenCalled()

    await user.type(within(modal).getByLabelText(/Motivo/), 'Inadimplência')
    await user.click(within(modal).getByRole('button', { name: 'Suspender barbearia' }))

    expect(h.suspendTenant).toHaveBeenCalledWith('awcode', 'Inadimplência')
    // Enquanto o servidor não responde, o modal continua aberto e travado.
    expect(within(modal).getByRole('button', { name: /Suspendendo/ })).toBeDisabled()

    liberar()
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
    expect(await screen.findByText('Barbearia suspensa.')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: /Reativar tenant/ })).toBeInTheDocument()
  })

  it('reativa pelo modal', async () => {
    h.status = 'suspended'
    h.activateTenant.mockImplementation(async () => {
      h.status = 'active'
      return detalhe()
    })
    const user = userEvent.setup()
    renderPage()

    await user.click(await screen.findByRole('button', { name: /Reativar tenant/ }))
    const modal = await screen.findByRole('dialog', { name: 'Reativar AW Code?' })
    await user.click(within(modal).getByRole('button', { name: 'Reativar barbearia' }))

    expect(h.activateTenant).toHaveBeenCalledWith('awcode')
    await waitFor(() => expect(screen.queryByText('Barbearia suspensa.')).not.toBeInTheDocument())
    expect(await screen.findByRole('button', { name: /Suspender tenant/ })).toBeInTheDocument()
  })

  it('em erro, o modal fica aberto para tentar de novo', async () => {
    h.suspendTenant.mockRejectedValue(new Error('Falhou'))
    const user = userEvent.setup()
    renderPage()

    await user.click(await screen.findByRole('button', { name: /Suspender tenant/ }))
    const modal = await screen.findByRole('dialog')
    await user.click(within(modal).getByRole('button', { name: 'Suspender barbearia' }))

    await waitFor(() => expect(within(modal).getByRole('button', { name: 'Suspender barbearia' })).toBeEnabled())
    expect(screen.getByRole('dialog')).toBeInTheDocument()
  })
})
