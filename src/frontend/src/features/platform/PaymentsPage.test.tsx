import { beforeEach, describe, expect, it, vi } from 'vitest'
import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { PaymentsPage } from './PaymentsPage'

const h = vi.hoisted(() => ({ list: vi.fn() }))
vi.mock('./api', () => ({ listPayments: (params: unknown) => h.list(params) }))

beforeEach(() => {
  Element.prototype.hasPointerCapture = vi.fn() as Element['hasPointerCapture']
  Element.prototype.scrollIntoView = vi.fn()
  h.list.mockReset().mockResolvedValue({
    data: [
      ...['requested', 'pending', 'completed', 'failed'].map((refundStatus) => ({
        id: refundStatus,
        tenantNome: refundStatus,
        amount: '50.00',
        status: refundStatus === 'completed' ? 'refunded' : 'paid',
        method: 'pix',
        provider: 'asaas',
        refundStatus,
        refundAmount: '50.00',
        refundConfirmedAmount: refundStatus === 'completed' ? '50.00' : '0.00',
      })),
      {
        id: 'legacy',
        tenantNome: 'Legado',
        amount: '50.00',
        status: 'refunded',
        method: 'pix',
        provider: 'asaas',
      },
    ],
    current_page: 1,
    last_page: 2,
    total: 25,
  })
})
function renderPage() {
  return render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <PaymentsPage />
    </QueryClientProvider>,
  )
}
describe('PaymentsPage — confirmação de estornos', () => {
  it('distingue quatro estados e legado sem prova, sem chamar solicitação de devolução', async () => {
    renderPage()
    for (const label of [
      'Estorno solicitado',
      'Aguardando confirmação do estorno',
      'Estorno concluído',
      'Estorno falhou',
      'Estorno em verificação',
    ]) {
      expect(await screen.findByText(label)).toBeInTheDocument()
    }
    const requested = screen.getByText('requested').closest('tr')!
    expect(within(requested).queryByText(/concluído|Devolvido/)).not.toBeInTheDocument()
    expect(screen.queryByText('refunded')).not.toBeInTheDocument()
  })
  it.each([
    ['requested', 'Estorno solicitado'],
    ['pending', 'Aguardando confirmação do estorno'],
    ['completed', 'Estorno concluído'],
    ['failed', 'Estorno falhou'],
  ])('filtro %s usa refundStatus no servidor e volta à primeira página', async (value, label) => {
    const user = userEvent.setup()
    renderPage()
    await screen.findByText('Legado')
    await user.click(screen.getByRole('button', { name: 'Próxima' }))
    await waitFor(() => expect(h.list).toHaveBeenLastCalledWith(expect.objectContaining({ page: 2 })))
    await user.click(screen.getByRole('combobox', { name: 'Estado do estorno' }))
    await user.click(await screen.findByRole('option', { name: label }))
    await waitFor(() =>
      expect(h.list).toHaveBeenLastCalledWith(expect.objectContaining({ page: 1, refundStatus: value })),
    )
  })
})
