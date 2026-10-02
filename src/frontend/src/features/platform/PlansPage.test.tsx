import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { PlansPage } from './PlansPage'

const h = vi.hoisted(() => ({ update: vi.fn(), create: vi.fn() }))

vi.mock('./api', () => ({
  listPlans: async () => [{
    id: 'pro', nome: 'Pro', slug: 'pro', preco: '149.90', billingInterval: 'monthly', trialDays: 14,
    maxBarbers: 8, maxUsers: 10, maxWhatsappMessages: 2000, allowCustomWhatsapp: false, allowOnlinePayments: true,
    features: ['agenda', 'clientes', 'online_payments', 'advanced_reports', 'beta_x'], ativo: true,
  }],
  updatePlan: (id: string, body: unknown) => h.update(id, body),
  createPlan: (body: unknown) => h.create(body),
  togglePlan: vi.fn(),
}))

function renderPage() {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  return render(<QueryClientProvider client={qc}><PlansPage /></QueryClientProvider>)
}

beforeEach(() => {
  Element.prototype.scrollIntoView = vi.fn() as unknown as Element['scrollIntoView']
  Element.prototype.hasPointerCapture = vi.fn() as unknown as Element['hasPointerCapture']
  h.update.mockResolvedValue({})
})
afterEach(() => vi.clearAllMocks())

describe('PlansPage — recursos do plano', () => {
  it('edita os recursos por seleção múltipla e envia um array', async () => {
    const user = userEvent.setup()
    renderPage()

    await user.click(await screen.findByRole('button', { name: 'Editar' }))
    const campo = screen.getByRole('combobox', { name: 'Recursos do plano' })

    // Nomes legíveis; online_payments sai (é o interruptor); recurso fora do catálogo é preservado.
    expect(within(campo).getByText('Agenda')).toBeInTheDocument()
    expect(within(campo).getByText('Relatórios avançados')).toBeInTheDocument()
    expect(within(campo).getByText('beta_x')).toBeInTheDocument()
    expect(within(campo).queryByText('online_payments')).not.toBeInTheDocument()

    await user.click(within(campo).getByRole('button', { name: 'Remover Clientes' }))
    await user.click(campo)
    await user.click(screen.getByRole('option', { name: /Acesso à API/ }))
    await user.keyboard('{Escape}')
    await user.click(screen.getByRole('button', { name: 'Salvar' }))

    await waitFor(() => expect(h.update).toHaveBeenCalled())
    expect(h.update.mock.calls[0][0]).toBe('pro')
    expect(h.update.mock.calls[0][1]).toMatchObject({
      features: ['agenda', 'advanced_reports', 'api_access', 'beta_x'],
      allowOnlinePayments: true,
    })
  })
})
