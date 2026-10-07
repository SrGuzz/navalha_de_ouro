import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { MemoryRouter } from 'react-router-dom'
import { useAuthStore } from '@/store/auth-store'
import { stubBrowserApis } from '@/features/landing/test-utils'
import { InvoicesPage } from './InvoicesPage'

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } })
}

const linha = (o: Record<string, unknown>) => ({
  id: 'i', tenantId: 't1', tenantNome: 'Navalha', amount: '129.90', status: 'paid', provider: 'asaas',
  providerPaymentId: 'pay_x', dueAt: '2026-10-01T00:00:00Z', paidAt: null, invoiceUrl: null,
  issuedMethod: 'PIX', availableMethod: null, paidMethod: null, paidCard: null, cardCharge: null, cardChargeError: null, ...o,
})

const LISTA = [
  linha({ id: 'aberta', status: 'pending', issuedMethod: 'CREDIT_CARD', availableMethod: 'CREDIT_CARD' }),
  linha({ id: 'paga', status: 'paid', issuedMethod: 'BOLETO', paidMethod: 'CREDIT_CARD', paidCard: { brand: 'MASTERCARD', last4: '5454' }, paidAt: '2026-10-02T00:00:00Z' }),
  linha({ id: 'antiga', status: 'paid', issuedMethod: null, paidMethod: null, paidAt: '2026-01-02T00:00:00Z' }),
]

let posts: { url: string; body: unknown }[] = []
let disponivel = 'CREDIT_CARD'

/** Painel da plataforma: emitida × paga via e disponibilizar PIX/boleto na fatura. */
describe('InvoicesPage — formas de pagamento', () => {
  beforeEach(() => {
    stubBrowserApis({ reducedMotion: true })
    posts = []
    disponivel = 'CREDIT_CARD'
    useAuthStore.setState({ platformToken: 'p', platform: { id: 'u1', name: 'Admin', email: 'a@x.com' } as never })
    window.history.pushState({}, '', '/platform/faturas')
    vi.stubGlobal('fetch', vi.fn(async (url: string, init?: RequestInit) => {
      if (init?.method === 'POST') {
        posts.push({ url, body: JSON.parse(String(init.body)) })
        disponivel = 'BOLETO'
        return json({ state: 'ready', message: 'ok', invoice: LISTA[0] })
      }
      if (url.includes('/api/platform/saas-invoices/aberta')) {
        return json({
          ...LISTA[0],
          availableMethod: disponivel,
          instructions: disponivel === 'BOLETO'
            ? { available: true, pix: { qrCode: null, copyPaste: 'PIX-HIBRIDO', expiresAt: null }, boleto: { digitableLine: '3419.LINHA', url: null } }
            : { available: true, pix: null, boleto: null },
          history: disponivel === 'BOLETO'
            ? [{ type: 'method_changed', fromMethod: 'CREDIT_CARD', toMethod: 'BOLETO', card: null, actor: 'platform_admin', message: null, at: '2026-10-07T10:00:00Z' }]
            : [],
        })
      }
      if (url.includes('/api/platform/saas-invoices')) return json({ data: LISTA, current_page: 1, last_page: 1, per_page: 20, total: 3 })
      return json({})
    }))
  })
  afterEach(() => vi.unstubAllGlobals())

  function renderPage() {
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } })
    render(
      <QueryClientProvider client={qc}>
        <MemoryRouter>
          <InvoicesPage />
        </MemoryRouter>
      </QueryClientProvider>,
    )
  }

  it('mostra emitida via e pago via (com bandeira e 4 dígitos), sem inventar registros antigos', async () => {
    renderPage()
    const tabela = await screen.findByRole('table')
    const [aberta, paga, antiga] = within(tabela).getAllByRole('row').slice(1)
    expect(within(aberta).getByText('Cartão de crédito')).toBeInTheDocument()
    expect(within(aberta).getByRole('button', { name: 'Escolher como pagar' })).toBeInTheDocument()
    expect(within(paga).getByText('Boleto')).toBeInTheDocument()
    expect(within(paga).getByText('Cartão de crédito •••• 5454')).toBeInTheDocument()
    expect(within(antiga).getAllByText('Não informada')).toHaveLength(2)
  })

  it('admin disponibiliza boleto na fatura e vê o histórico, sem opção de cobrar cartão', async () => {
    const user = userEvent.setup()
    renderPage()
    const tabela = await screen.findByRole('table')
    await user.click(within(tabela).getByRole('button', { name: 'Escolher como pagar' }))
    const dialogo = await screen.findByRole('dialog')

    expect(await within(dialogo).findByRole('button', { name: /Boleto/ })).toBeInTheDocument()
    expect(within(dialogo).queryByRole('button', { name: /Cartão/ })).not.toBeInTheDocument()
    await user.click(within(dialogo).getByRole('button', { name: /Boleto/ }))

    expect(await within(dialogo).findByText('3419.LINHA')).toBeInTheDocument()
    expect(posts).toEqual([{ url: '/api/platform/saas-invoices/aberta/payment-method', body: { method: 'BOLETO' } }])
    expect(within(dialogo).getByText('Forma de pagamento alterada pela plataforma: Cartão de crédito → Boleto')).toBeInTheDocument()
  })
})
