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
  issuedMethod: 'PIX',
  availableMethod: null,
  paidMethod: null,
  paidCard: null,
  invoiceUrl: 'https://sandbox.asaas.com/i/x',
  bankSlipUrl: null,
  cardCharge: null,
  cardChargeError: null,
  createdAt: null,
  planName: 'Pro',
  currentContract: true,
  history: [],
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
    // Emitida no cartão, registro antigo sem forma de emissão conhecida.
    fatura({ id: 'f-aberta', status: 'expired', issuedMethod: null, availableMethod: 'CREDIT_CARD' }),
    fatura({ id: 'f-verif', status: 'pending', issuedMethod: 'CREDIT_CARD', availableMethod: 'CREDIT_CARD', cardCharge: 'verifying' }),
    fatura({ id: 'f-antiga', status: 'paid', issuedMethod: 'BOLETO', paidMethod: 'PIX', planName: 'Start', currentContract: false, paidAt: '2026-06-01T00:00:00Z' }),
    fatura({ id: 'f-cartao', status: 'paid', issuedMethod: 'PIX', paidMethod: 'CREDIT_CARD', paidCard: { brand: 'VISA', last4: '4242' }, planName: 'Plus', paidAt: '2026-07-01T00:00:00Z' }),
  ],
  meta: { currentPage: 1, lastPage: 1, perPage: 10, total: 4 },
}

const PLANOS = {
  currentPlanId: 'p',
  blocked: null,
  billingComplete: true,
  plans: [
    { id: 'p', nome: 'Pro', preco: '129.90', priceOnRequest: false, billingInterval: 'monthly', maxBarbers: 8, maxUsers: 15, maxClients: null,
      maxWhatsappMessages: 2000, features: [], current: true, blockers: [], losses: [], notices: [], effect: '' },
    { id: 'premium', nome: 'Premium', preco: '299.90', priceOnRequest: false, billingInterval: 'monthly', maxBarbers: null, maxUsers: null,
      maxClients: null, maxWhatsappMessages: null, features: ['custom_whatsapp'], current: false, blockers: [], losses: [], notices: [],
      effect: 'Os recursos mudam na hora; o novo valor (R$ 299,90/mês) entra nas próximas mensalidades.' },
  ],
}

/** O valor vem formatado com espaço não separável (pt-BR). */
const PAGAR = /^Pagar R\$\s129,90$/

const PIX = { qrCode: null, copyPaste: 'PIX-COPIA-E-COLA', expiresAt: null }

let posts: { url: string; body: unknown }[] = []
let visaoGeral: Record<string, unknown> = OVERVIEW
let respostaForma: () => Response | Promise<Response> = () => json({ message: 'ok', paymentMethod: OVERVIEW.paymentMethod })
let respostaPagar: (body: { method: string }) => Response | Promise<Response>
/** Estado da fatura aberta no "servidor". */
let disponivel: string

function detalheAberta() {
  return {
    ...LISTA.data[0],
    availableMethod: disponivel,
    instructions: { available: true, pix: ['PIX', 'BOLETO'].includes(disponivel) ? PIX : null, boleto: disponivel === 'BOLETO' ? { digitableLine: '3419.LINHA', url: null } : null },
    history: [{ type: 'invoice_issued', fromMethod: null, toMethod: null, card: null, actor: 'system', message: null, at: '2026-09-01T10:00:00Z' }],
  }
}

function stubFetch() {
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string, init?: RequestInit) => {
      if (init?.method === 'POST' || init?.method === 'PUT') {
        const body = init.body ? JSON.parse(String(init.body)) : null
        posts.push({ url, body })
        if (url.endsWith('/payment-method')) return respostaForma()
        if (url.endsWith('/pay')) return respostaPagar(body)
        if (url.endsWith('/api/billing/plan')) return json({ message: 'Plano alterado para Premium.', effect: 'Os recursos mudam na hora.' })
      }
      if (url.includes('/api/billing/plans')) return json(PLANOS)
      if (url.includes('/api/billing/invoices/f-aberta')) return json(detalheAberta())
      if (url.includes('/api/billing/invoices/f-verif')) return json({ ...LISTA.data[1], instructions: { available: true, pix: null, boleto: null } })
      if (url.includes('/api/billing/invoices/f-antiga')) {
        return json({
          ...LISTA.data[2],
          instructions: { available: false },
          history: [{ type: 'payment_confirmed', fromMethod: null, toMethod: 'PIX', card: null, actor: 'system', message: null, at: '2026-06-01T10:00:00Z' }],
        })
      }
      if (url.includes('/api/billing/invoices')) return json(LISTA)
      if (url.includes('/api/billing')) return json(visaoGeral)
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

async function abrirFatura(user: ReturnType<typeof userEvent.setup>, indice: number) {
  const tabela = await screen.findByRole('table')
  const linhas = within(tabela).getAllByRole('row').slice(1)
  await user.click(within(linhas[indice]).getByRole('button'))
  return screen.findByRole('dialog')
}

describe('FaturasPage', () => {
  beforeEach(() => {
    stubBrowserApis({ reducedMotion: true })
    posts = []
    visaoGeral = OVERVIEW
    disponivel = 'CREDIT_CARD'
    respostaForma = () => json({ message: 'ok', paymentMethod: OVERVIEW.paymentMethod })
    respostaPagar = () => json({ state: 'ready', message: 'ok', invoice: LISTA.data[0] })
    useAuthStore.setState({ adminToken: 't', admin: { id: 1, nome: 'D', email: 'd@x.com', perfil: 'dono' } })
    window.history.pushState({}, '', '/admin/faturas')
    stubFetch()
  })
  afterEach(() => vi.unstubAllGlobals())

  it('lista emitida via e pago via (do provedor), sem inventar forma de registros antigos', async () => {
    renderPage()

    expect(await screen.findByText('Painel suspenso por falta de pagamento')).toBeInTheDocument()
    expect(screen.getByText(/não é usado enquanto a forma escolhida for outra/)).toBeInTheDocument()

    const tabela = await screen.findByRole('table')
    expect(within(tabela).getByRole('columnheader', { name: 'Emitida via' })).toBeInTheDocument()
    expect(within(tabela).getByRole('columnheader', { name: 'Pago via' })).toBeInTheDocument()
    const [aberta, verif, antiga, cartao] = within(tabela).getAllByRole('row').slice(1)
    expect(within(aberta).getByText('Não informada')).toBeInTheDocument()
    expect(within(aberta).getByRole('button', { name: 'Escolher como pagar' })).toBeInTheDocument()
    expect(within(verif).getByText('Em verificação')).toBeInTheDocument()
    // Emitida boleto, paga com PIX: as duas aparecem, cada uma no seu lugar.
    expect(within(antiga).getByText('Boleto')).toBeInTheDocument()
    expect(within(antiga).getByText('PIX')).toBeInTheDocument()
    expect(within(cartao).getByText(/Cartão de crédito/)).toBeInTheDocument()
    expect(within(cartao).getByText('•••• 4242')).toBeInTheDocument()
  })

  it('escolher PIX numa fatura emitida no cartão gera o PIX só desta fatura', async () => {
    const user = userEvent.setup()
    respostaPagar = () => {
      disponivel = 'PIX'
      return json({ state: 'ready', message: 'ok', invoice: { ...LISTA.data[0], availableMethod: 'PIX' } })
    }
    renderPage()

    const dialogo = await abrirFatura(user, 0)
    expect(await within(dialogo).findByText('Disponível agora')).toBeInTheDocument()
    // A cobrança só aceita cartão: o cartão vem selecionado.
    expect(within(dialogo).getByRole('radio', { name: 'Cartão' })).toHaveAttribute('aria-checked', 'true')

    await user.click(within(dialogo).getByRole('radio', { name: 'PIX' }))
    expect(await within(dialogo).findByText(/valor e vencimento continuam os mesmos/)).toBeInTheDocument()
    await user.click(within(dialogo).getByRole('button', { name: 'Gerar PIX para esta fatura' }))

    expect(await within(dialogo).findByText('PIX-COPIA-E-COLA')).toBeInTheDocument()
    expect(posts.filter((p) => p.url.endsWith('/f-aberta/pay'))).toEqual([{ url: '/api/billing/invoices/f-aberta/pay', body: { method: 'PIX' } }])
    // Nada mexe na forma de pagamento da assinatura.
    expect(posts.some((p) => p.url.endsWith('/payment-method'))).toBe(false)
  })

  it('cartão salvo: autorização obrigatória, sem clique duplo, recusa mostra o erro e mantém as outras opções', async () => {
    const user = userEvent.setup()
    let responder: (() => void) | null = null
    respostaPagar = () =>
      new Promise<Response>((r) => (responder = () => r(json({
        state: 'failed', message: 'Pagamento não autorizado pelo cartão. A forma anterior da fatura continua disponível.',
        invoice: { ...LISTA.data[0], cardCharge: 'failed' },
      }))))
    renderPage()

    const dialogo = await abrirFatura(user, 0)
    await within(dialogo).findByText('Disponível agora')
    expect(within(dialogo).getByRole('radio', { name: 'Usar VISA •••• 1111' })).toHaveAttribute('aria-checked', 'true')

    await user.click(within(dialogo).getByRole('button', { name: PAGAR }))
    expect(within(dialogo).getByText('Marque a autorização para pagar.')).toBeInTheDocument()
    expect(posts).toHaveLength(0)

    await user.click(within(dialogo).getByRole('checkbox'))
    await user.dblClick(within(dialogo).getByRole('button', { name: PAGAR }))
    expect(await within(dialogo).findByRole('button', { name: /Processando pagamento/ })).toBeDisabled()
    responder!()

    expect(await within(dialogo).findByText(/Pagamento não autorizado pelo cartão/)).toBeInTheDocument()
    const pagamentos = posts.filter((p) => p.url.endsWith('/pay'))
    expect(pagamentos).toHaveLength(1)
    expect(pagamentos[0].body).toEqual({ method: 'CREDIT_CARD', consent: true })
    // Não mostra "Paga": o status só muda com a confirmação do provedor.
    expect(within(dialogo).queryByText('Paga')).not.toBeInTheDocument()
    expect(within(dialogo).getByRole('radio', { name: 'Boleto' })).toBeEnabled()
  })

  it('cartão novo: dados só desta fatura e validação antes de enviar', async () => {
    const user = userEvent.setup()
    respostaPagar = () => json({ state: 'verifying', message: 'Pagamento no cartão em verificação.', invoice: { ...LISTA.data[0], cardCharge: 'verifying' } })
    renderPage()

    const dialogo = await abrirFatura(user, 0)
    await within(dialogo).findByText('Disponível agora')
    await user.click(within(dialogo).getByRole('radio', { name: 'Usar outro cartão' }))
    expect(within(dialogo).getByText('Este cartão é usado só nesta fatura e não é salvo.')).toBeInTheDocument()
    await user.click(within(dialogo).getByRole('checkbox'))
    await user.click(within(dialogo).getByRole('button', { name: PAGAR }))
    expect(within(dialogo).getByText('Número do cartão incompleto.')).toBeInTheDocument()
    expect(posts).toHaveLength(0)

    await user.type(within(dialogo).getByLabelText('Número do cartão'), '4111111111111111')
    await user.type(within(dialogo).getByLabelText('Nome impresso no cartão'), 'dono')
    await user.type(within(dialogo).getByLabelText('Mês'), '12')
    await user.type(within(dialogo).getByLabelText('Ano'), '2031')
    await user.type(within(dialogo).getByLabelText('CVV'), '123')
    await user.click(within(dialogo).getByRole('button', { name: PAGAR }))

    await waitFor(() => expect(posts.filter((p) => p.url.endsWith('/pay'))).toHaveLength(1))
    expect(posts[0].body).toMatchObject({ method: 'CREDIT_CARD', consent: true, card: { number: '4111111111111111', holderName: 'DONO' } })
  })

  it('tentativa em verificação bloqueia novas escolhas; fatura paga mostra o histórico do provedor', async () => {
    const user = userEvent.setup()
    renderPage()

    let dialogo = await abrirFatura(user, 1)
    expect(await within(dialogo).findByText(/Pagamento no cartão em verificação/)).toBeInTheDocument()
    expect(within(dialogo).queryByRole('radiogroup', { name: 'Meio de pagamento desta fatura' })).not.toBeInTheDocument()
    await user.keyboard('{Escape}')

    dialogo = await abrirFatura(user, 2)
    expect(await within(dialogo).findByText('Histórico desta fatura')).toBeInTheDocument()
    expect(within(dialogo).getByText('Pagamento confirmado pelo provedor via PIX')).toBeInTheDocument()
    expect(within(dialogo).getByText('Pago via')).toBeInTheDocument()
    expect(within(dialogo).queryByText('Escolher como pagar')).not.toBeInTheDocument()
  })

  it('forma de pagamento da assinatura: autorização explícita, sem envio duplo e dados mantidos após erro', async () => {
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
    await user.dblClick(screen.getByRole('button', { name: 'Salvar forma de pagamento' }))
    expect(await screen.findByRole('button', { name: /Validando cartão/ })).toBeDisabled()
    responder!()

    expect(await screen.findByText('Não foi possível validar este cartão.')).toBeInTheDocument()
    expect(posts.filter((p) => p.url.endsWith('/payment-method'))).toHaveLength(1)
    expect(screen.getByLabelText('Nome impresso no cartão')).toHaveValue('DONO TESTE')
    expect(screen.getByLabelText('CVV')).toHaveValue('')
  })
  it('filial paga pela matriz: aviso, sem troca de plano nem forma de pagamento', async () => {
    visaoGeral = {
      ...OVERVIEW,
      restriction: { access: false, reason: 'past_due', graceEndsAt: null },
      subscription: null,
      coberta: { matrizNome: 'Navalha Matriz' },
      unidadesCobertas: [],
    }
    renderPage()

    expect(await screen.findByText(/A mensalidade e as faturas ficam no painel da matriz/)).toBeInTheDocument()
    expect(screen.getByRole('alert')).toHaveTextContent('paga pela matriz Navalha Matriz')
    expect(screen.getByText(/Plano da rede, pago pela matriz Navalha Matriz/)).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Trocar plano' })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Alterar' })).not.toBeInTheDocument()
  })

  it('matriz mostra as unidades que a mensalidade cobre', async () => {
    visaoGeral = { ...OVERVIEW, coberta: null, unidadesCobertas: ['Navalha Centro', 'Navalha Sul'] }
    renderPage()

    expect(await screen.findByText('Navalha Centro, Navalha Sul')).toBeInTheDocument()
  })

  it('o dono troca o plano pela própria tela de Faturas', async () => {
    const user = userEvent.setup()
    renderPage()

    await user.click(await screen.findByRole('button', { name: 'Trocar plano' }))
    const dialogo = await screen.findByRole('dialog')
    await user.click(await within(dialogo).findByRole('radio', { name: /Premium/ }))
    expect(within(dialogo).getByText(/entra nas próximas mensalidades/)).toBeInTheDocument()
    await user.click(within(dialogo).getByRole('button', { name: 'Trocar para Premium' }))

    await waitFor(() => expect(posts.some((p) => p.url.endsWith('/api/billing/plan'))).toBe(true))
    expect(posts.find((p) => p.url.endsWith('/api/billing/plan'))?.body).toEqual({ saasPlanId: 'premium' })
  })

  it('cobrança extra abre como avulsa, com a descrição e sem "contrato anterior"', async () => {
    const user = userEvent.setup()
    const extra = fatura({ id: 'f-extra', status: 'pending', purpose: 'extra', description: 'Consultoria de implantação', planName: null, currentContract: null, availableMethod: 'PIX' })
    LISTA.data.push(extra)
    const base = globalThis.fetch
    vi.stubGlobal('fetch', vi.fn(async (url: string, init?: RequestInit) =>
      url.includes('/api/billing/invoices/f-extra')
        ? json({ ...extra, instructions: { available: true, pix: PIX, boleto: null }, history: [] })
        : base(url, init)))
    try {
      renderPage()

      const dialogo = await abrirFatura(user, 4)
      expect(await within(dialogo).findByText('Cobrança avulsa')).toBeInTheDocument()
      expect(within(dialogo).getByText('Consultoria de implantação')).toBeInTheDocument()
      expect(within(dialogo).queryByText(/contrato anterior/)).not.toBeInTheDocument()
      expect(within(dialogo).queryByText('Fatura da mensalidade')).not.toBeInTheDocument()
    } finally {
      LISTA.data.pop()
    }
  })
})
