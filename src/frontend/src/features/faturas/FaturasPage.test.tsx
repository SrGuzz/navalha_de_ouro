import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { MemoryRouter } from 'react-router-dom'
import { useAuthStore } from '@/store/auth-store'
import { stubBrowserApis } from '@/features/landing/test-utils'
import { FaturasPage } from './FaturasPage'

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } })
}

const fatura = (o: Record<string, unknown>) => ({
  id: 'f',
  amount: '129.90',
  status: 'paid',
  dueAt: '2026-10-10T00:00:00Z',
  paidAt: null,
  cancelledAt: null,
  expiredAt: null,
  refundedAt: null,
  periodStart: null,
  periodEnd: null,
  expectedMethod: 'PIX',
  paidMethod: null,
  invoiceUrl: 'https://sandbox.asaas.com/i/x',
  bankSlipUrl: null,
  cardCharge: null,
  cardChargeError: null,
  createdAt: null,
  planName: 'Pro',
  currentContract: true,
  ...o,
})

const OVERVIEW = {
  access: false,
  restriction: { access: false, reason: 'suspended_financial', graceEndsAt: null },
  subscription: {
    id: 's', status: 'suspended', trialEndsAt: null, currentPeriodStart: null, currentPeriodEnd: '2026-10-01T00:00:00Z',
    gracePeriodEndsAt: null, cancelledAt: null, nextDueAt: '2026-09-20T00:00:00Z', recurrenceReady: true, setupIssue: null,
  },
  plan: { id: 'p', nome: 'Pro', preco: '129.90', billingInterval: 'monthly', free: false },
  paymentMethod: { preferred: 'PIX', card: { brand: 'VISA', last4: '1111' }, authorizedAt: null },
  billingProfile: { complete: true, name: 'Dono', email: 'd@x.com', document: '***.***.247-25', hasDocument: true, postalCode: '30130000', addressNumber: '1', phone: '31999998888' },
}

const LISTA = {
  data: [
    fatura({ id: 'f-aberta', status: 'expired', expectedMethod: null }),
    fatura({ id: 'f-verif', status: 'pending', expectedMethod: 'CREDIT_CARD', cardCharge: 'verifying' }),
    fatura({ id: 'f-antiga', status: 'paid', expectedMethod: 'BOLETO', paidMethod: 'PIX', planName: 'Start', currentContract: false, paidAt: '2026-06-01T00:00:00Z' }),
  ],
  meta: { currentPage: 1, lastPage: 1, perPage: 10, total: 3 },
}

let posts: { url: string; body: unknown }[] = []
let respostaForma: () => Response | Promise<Response> = () => json({ message: 'ok', paymentMethod: OVERVIEW.paymentMethod })
let liberarPagamento: (() => void) | null = null

function stubFetch() {
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string, init?: RequestInit) => {
      if (init?.method === 'POST' || init?.method === 'PUT') {
        posts.push({ url, body: init.body ? JSON.parse(String(init.body)) : null })
        if (url.endsWith('/payment-method')) return respostaForma()
        if (url.includes('/pay-with-card')) {
          await new Promise<void>((r) => (liberarPagamento = r))
          return json({ state: 'verifying', message: 'Pagamento em verificação.', invoice: LISTA.data[0] })
        }
      }
      if (url.includes('/api/billing/invoices/f-aberta')) {
        return json({ ...LISTA.data[0], instructions: { available: true, pix: { qrCode: null, copyPaste: 'PIX-COPIA-E-COLA', expiresAt: null }, boleto: { digitableLine: '3419.LINHA', url: null } } })
      }
      if (url.includes('/api/billing/invoices')) return json(LISTA)
      if (url.includes('/api/billing')) return json(OVERVIEW)
      return json({})
    }),
  )
}

function renderPage() {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  return render(
    <QueryClientProvider client={qc}>
      <MemoryRouter>
        <FaturasPage />
      </MemoryRouter>
    </QueryClientProvider>,
  )
}

describe('FaturasPage', () => {
  beforeEach(() => {
    stubBrowserApis({ reducedMotion: true })
    posts = []
    respostaForma = () => json({ message: 'ok', paymentMethod: OVERVIEW.paymentMethod })
    useAuthStore.setState({ adminToken: 't', admin: { id: 1, nome: 'D', email: 'd@x.com', perfil: 'dono' } })
    window.history.pushState({}, '', '/admin/faturas')
    stubFetch()
  })
  afterEach(() => vi.unstubAllGlobals())

  it('mostra restrição, assinatura, forma atual e histórico com forma prevista × usada', async () => {
    renderPage()

    expect(await screen.findByText('Painel suspenso por falta de pagamento')).toBeInTheDocument()
    expect(screen.getByText('Suspensa')).toBeInTheDocument()
    expect(screen.getByText(/VISA •••• 1111/)).toBeInTheDocument()
    expect(screen.getByText(/não é usado enquanto a forma escolhida for outra/)).toBeInTheDocument()

    const tabela = await screen.findByRole('table')
    expect(within(tabela).getByText('Vencida')).toBeInTheDocument()
    expect(within(tabela).getByText('Em verificação')).toBeInTheDocument()
    expect(within(tabela).getByText('(anterior)')).toBeInTheDocument()
    expect(within(tabela).getByText('Qualquer forma')).toBeInTheDocument()
    // Prevista boleto, paga com PIX: as duas aparecem, sem inferir pela preferência atual.
    const antiga = within(tabela).getByText('Start').closest('tr')!
    expect(within(antiga).getByText(/Boleto/)).toBeInTheDocument()
    expect(within(antiga).getByText('PIX')).toBeInTheDocument()
  })

  it('cartão exige autorização explícita, protege contra envio duplo e mantém dados após erro', async () => {
    const user = userEvent.setup()
    let responder: (() => void) | null = null
    respostaForma = () =>
      new Promise<Response>((r) => (responder = () => r(json({ message: 'Não foi possível validar este cartão.' }, 422))))
    renderPage()

    await user.click(await screen.findByRole('button', { name: 'Alterar' }))
    await user.click(screen.getByRole('radio', { name: /Cartão de crédito/ }))
    await user.click(screen.getByRole('radio', { name: 'Cadastrar outro cartão' }))
    await user.type(screen.getByLabelText('Número do cartão'), '4111111111111111')
    await user.type(screen.getByLabelText('Nome impresso no cartão'), 'dono teste')
    await user.type(screen.getByLabelText('Mês'), '12')
    await user.type(screen.getByLabelText('Ano'), '2031')
    await user.type(screen.getByLabelText('CVV'), '123')

    await user.click(screen.getByRole('button', { name: 'Salvar forma de pagamento' }))
    expect(screen.getByText('Marque a autorização para usar o cartão.')).toBeInTheDocument()
    expect(posts).toHaveLength(0)

    await user.click(screen.getByRole('checkbox'))
    const salvar = screen.getByRole('button', { name: 'Salvar forma de pagamento' })
    await user.dblClick(salvar) // clique duplo enquanto o servidor ainda responde
    expect(await screen.findByRole('button', { name: /Validando cartão/ })).toBeDisabled()
    await user.keyboard('{Enter}')
    responder!()

    expect(await screen.findByText('Não foi possível validar este cartão.')).toBeInTheDocument()
    expect(posts.filter((p) => p.url.endsWith('/payment-method'))).toHaveLength(1)
    expect(posts[0].body).toMatchObject({ billingType: 'CREDIT_CARD', consent: true, card: { number: '4111111111111111', holderName: 'DONO TESTE' } })
    // Dados não sensíveis ficam; o CVV precisa ser redigitado.
    expect(screen.getByLabelText('Nome impresso no cartão')).toHaveValue('DONO TESTE')
    expect(screen.getByLabelText('CVV')).toHaveValue('')
  })

  it('fatura vencida: PIX copia e cola, boleto e pagamento com cartão salvo sem clique duplo', async () => {
    const user = userEvent.setup()
    renderPage()

    const tabela = await screen.findByRole('table')
    await user.click(within(tabela).getAllByRole('button', { name: 'Pagar' })[0])

    expect(await screen.findByText('PIX-COPIA-E-COLA')).toBeInTheDocument()
    expect(screen.getByText('3419.LINHA')).toBeInTheDocument()
    expect(screen.getByText(/não é nota fiscal/)).toBeInTheDocument()

    const pagar = screen.getByRole('button', { name: /Pagar com VISA •••• 1111/ })
    await user.click(pagar)
    expect(await screen.findByRole('button', { name: /Processando/ })).toBeDisabled()
    await user.click(screen.getByRole('button', { name: /Processando/ }))
    expect(posts.filter((p) => p.url.includes('/pay-with-card'))).toHaveLength(1)

    liberarPagamento?.()
    await waitFor(() => expect(screen.queryByRole('button', { name: /Processando/ })).not.toBeInTheDocument())
  })
})
