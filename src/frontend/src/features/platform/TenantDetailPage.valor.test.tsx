import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import type { TenantDetail } from './api'
import { TenantDetailPage } from './TenantDetailPage'

const h = vi.hoisted(() => ({
  combinado: null as string | null,
  setContractedPrice: vi.fn(),
  changeTenantPlan: vi.fn(),
}))

function detalhe(): TenantDetail {
  return {
    id: 'navalha', nome: 'Navalha', slug: null, subdomain: 'navalha', status: 'active',
    timezone: 'America/Sao_Paulo', whatsappMode: 'platform', saasPlanId: 'pro', criadoEm: null,
    domainProvisioning: null, onlinePaymentEnabled: false,
    subscription: {
      id: 'sub_1', status: 'active', saasPlanId: 'pro', trialEndsAt: null, currentPeriodEnd: null,
      gracePeriodEndsAt: null, cancelledAt: null, precoCatalogo: '199.90', precoCombinado: h.combinado,
      precoCombinadoMotivo: h.combinado ? 'Contrato anual' : null, precoCombinadoEm: null,
      valorCobrado: h.combinado ?? '199.90',
      historicoPreco: h.combinado ? [{ de: null, para: 149.9, motivo: 'Contrato anual', em: '2026-10-01T12:00:00Z' }] : [],
    },
    usage: { users: { used: 1, limit: 1 }, barbers: { used: 0, limit: 1 }, whatsapp_messages: { used: 0, limit: 0 } },
  }
}

vi.mock('./api', () => ({
  getTenant: vi.fn(async () => detalhe()),
  listPlans: vi.fn(async () => [
    { id: 'pro', nome: 'Pro', preco: '199.90' },
    { id: 'max', nome: 'Max', preco: '299.90' },
  ]),
  getTenantBilling: vi.fn(async () => ({ invoices: [] })),
  createExtraInvoice: vi.fn(),
  cancelExtraInvoice: vi.fn(),
  suspendTenant: vi.fn(),
  activateTenant: vi.fn(),
  changeTenantPlan: h.changeTenantPlan,
  subscribeTenantPlan: vi.fn(),
  grantTrial: vi.fn(),
  retryTenantProvisioning: vi.fn(),
  setContractedPrice: h.setContractedPrice,
}))

function renderPage() {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  return render(
    <QueryClientProvider client={qc}>
      <MemoryRouter initialEntries={['/platform/tenants/navalha']}>
        <Routes>
          <Route path="/platform/tenants/:id" element={<TenantDetailPage />} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  )
}

beforeAll(() => {
  // O Select do Radix usa estas APIs do navegador, que o jsdom não tem.
  Element.prototype.hasPointerCapture ??= () => false
  Element.prototype.releasePointerCapture ??= () => {}
  Element.prototype.scrollIntoView ??= () => {}
})

beforeEach(() => {
  h.combinado = null
  h.setContractedPrice.mockReset()
  h.changeTenantPlan.mockReset()
})

describe('TenantDetailPage — valor combinado', () => {
  it('combina um valor com motivo (vírgula aceita) e só envia com o motivo preenchido', async () => {
    const user = userEvent.setup()
    h.setContractedPrice.mockImplementation(async () => {
      h.combinado = '149.90'
      return {}
    })
    renderPage()

    const salvar = await screen.findByRole('button', { name: 'Salvar valor' })
    await user.type(screen.getByLabelText('Novo valor por período (R$)'), '149,90')
    expect(salvar).toBeDisabled()
    await user.type(screen.getByLabelText('Motivo (fica no histórico)'), 'Contrato anual')
    await user.click(salvar)

    await waitFor(() => expect(h.setContractedPrice).toHaveBeenCalledWith('navalha', 149.9, 'Contrato anual'))
    expect(await screen.findByText('combinado')).toBeInTheDocument()
  })

  it('volta ao preço do plano', async () => {
    const user = userEvent.setup()
    h.combinado = '149.90'
    h.setContractedPrice.mockResolvedValue({})
    renderPage()

    await user.type(await screen.findByLabelText('Motivo (fica no histórico)'), 'Fim do contrato')
    await user.click(screen.getByRole('button', { name: 'Voltar ao preço do plano' }))

    await waitFor(() => expect(h.setContractedPrice).toHaveBeenCalledWith('navalha', null, 'Fim do contrato'))
  })

  it('com valor combinado, trocar de plano pede o novo valor antes', async () => {
    const user = userEvent.setup()
    h.combinado = '149.90'
    h.changeTenantPlan.mockResolvedValue({})
    renderPage()

    await screen.findByRole('button', { name: 'Trocar plano' })
    await user.click(screen.getByRole('combobox'))
    await user.click(await screen.findByRole('option', { name: /Max/ }))
    await user.click(screen.getByRole('button', { name: 'Trocar plano' }))

    const dialogo = await screen.findByRole('dialog', { name: 'Trocar o plano desta barbearia?' })
    await user.type(within(dialogo).getByLabelText('Valor combinado no plano novo (opcional)'), '239,90')
    await user.type(within(dialogo).getByLabelText('Motivo'), 'Upgrade com desconto')
    await user.click(within(dialogo).getByRole('button', { name: 'Trocar plano' }))

    await waitFor(() => expect(h.changeTenantPlan).toHaveBeenCalledWith('navalha', 'max', { precoCombinado: 239.9, motivo: 'Upgrade com desconto' }))
  })
})
