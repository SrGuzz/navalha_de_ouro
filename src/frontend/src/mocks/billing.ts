import { http, HttpResponse } from 'msw'
import type { BillingType, Invoice, PaymentMethod } from '@/features/faturas/api'

/**
 * Mensalidade da plataforma no dev sem backend (MSW). Cenário padrão: plano Pro
 * em dia. `localStorage['mock:billing'] = 'suspenso'` simula o painel restrito
 * por falta de pagamento (pagar a fatura vencida "libera" de volta).
 */

const dia = 86_400_000
const iso = (offsetDias: number) => new Date(Date.now() + offsetDias * dia).toISOString()
const data = (offsetDias: number) => iso(offsetDias).slice(0, 10)

function cenarioSuspenso(): boolean {
  try {
    return localStorage.getItem('mock:billing') === 'suspenso'
  } catch {
    return false
  }
}

let suspenso = cenarioSuspenso()
let forma: PaymentMethod = { preferred: 'PIX', card: null, authorizedAt: null }
let perfil = {
  complete: true,
  name: 'Ricardo Amaral',
  email: 'financeiro@navalhadeouro.com.br',
  document: '***.***.247-25',
  hasDocument: true,
  postalCode: '30130000',
  addressNumber: '100',
  phone: '31999998888',
}

const base = (o: Partial<Invoice>): Invoice => ({
  id: 'inv',
  amount: '129.90',
  status: 'paid',
  dueAt: iso(0),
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
  history: [],
  invoiceUrl: 'https://sandbox.asaas.com/i/exemplo',
  bankSlipUrl: null,
  cardCharge: null,
  cardChargeError: null,
  createdAt: iso(-40),
  planName: 'Pro',
  currentContract: true,
  ...o,
})

let faturas: Invoice[] = [
  base({
    id: 'inv-aberta', status: suspenso ? 'expired' : 'pending', dueAt: iso(suspenso ? -12 : 6), expiredAt: suspenso ? iso(-11) : null,
    issuedMethod: 'CREDIT_CARD', availableMethod: 'CREDIT_CARD',
    history: [{ type: 'invoice_issued', fromMethod: null, toMethod: 'CREDIT_CARD', card: null, actor: 'system', message: null, at: iso(-15) }],
  }),
  base({ id: 'inv-2', status: 'paid', dueAt: iso(-24), paidAt: iso(-24), paidMethod: 'PIX', periodStart: data(-24), periodEnd: data(6) }),
  base({ id: 'inv-3', status: 'paid', dueAt: iso(-54), paidAt: iso(-52), issuedMethod: 'BOLETO', paidMethod: 'BOLETO', periodStart: data(-54), periodEnd: data(-24) }),
  base({ id: 'inv-4', status: 'paid', dueAt: iso(-84), paidAt: iso(-84), amount: '99.90', planName: 'Start+', currentContract: false, paidMethod: 'PIX', periodStart: data(-84), periodEnd: data(-54) }),
]

function status() {
  return suspenso
    ? { access: false, reason: 'suspended_financial', graceEndsAt: null, canManage: true }
    : { access: true, reason: null, graceEndsAt: null, canManage: true }
}

function overview() {
  return {
    access: !suspenso,
    restriction: { access: !suspenso, reason: suspenso ? 'suspended_financial' : null, graceEndsAt: null },
    subscription: {
      id: 'sub-mock',
      status: suspenso ? 'suspended' : 'active',
      trialEndsAt: null,
      currentPeriodStart: iso(-24),
      currentPeriodEnd: iso(6),
      gracePeriodEndsAt: null,
      cancelledAt: null,
      nextDueAt: faturas[0].dueAt,
      recurrenceReady: true,
      setupIssue: null,
    },
    plan: { id: 'saas-pro', nome: 'Pro', preco: '129.90', billingInterval: 'monthly', free: false },
    paymentMethod: forma,
    billingProfile: perfil,
    invoices: [],
  }
}

function pagar(id: string, metodo: BillingType) {
  faturas = faturas.map((f) => (f.id === id ? { ...f, status: 'paid', paidAt: iso(0), paidMethod: metodo, cardCharge: null } : f))
  suspenso = false
}

export const billingHandlers = [
  http.get('/api/billing/status', () => HttpResponse.json(status())),
  http.get('/api/billing', () => HttpResponse.json(overview())),
  http.get('/api/billing/invoices', ({ request }) => {
    const page = Number(new URL(request.url).searchParams.get('page') ?? 1)
    const porPagina = 10
    return HttpResponse.json({
      data: faturas.slice((page - 1) * porPagina, page * porPagina),
      meta: { currentPage: page, lastPage: Math.max(1, Math.ceil(faturas.length / porPagina)), perPage: porPagina, total: faturas.length },
    })
  }),
  http.get('/api/billing/invoices/:id', ({ params }) => {
    const f = faturas.find((x) => x.id === params.id)
    if (!f) return HttpResponse.json({ message: 'Não encontrado.' }, { status: 404 })
    const aberta = f.status === 'pending' || f.status === 'expired'
    return HttpResponse.json({
      ...f,
      instructions: aberta
        ? {
            available: true,
            pix: ['PIX', 'BOLETO', 'UNDEFINED'].includes(f.availableMethod ?? '')
              ? { qrCode: null, copyPaste: '00020126580014br.gov.bcb.pix0136mock-navalha-de-ouro5204000053039865406129.905802BR', expiresAt: data(1) + ' 23:59:59' }
              : null,
            boleto: ['BOLETO', 'UNDEFINED'].includes(f.availableMethod ?? '')
              ? { digitableLine: '34191.79001 01043.510047 91020.150008 1 12340000012990', url: 'https://sandbox.asaas.com/b/pdf/exemplo' }
              : null,
          }
        : { available: false },
    })
  }),
  http.put('/api/billing/profile', async ({ request }) => {
    const b = (await request.json()) as Record<string, string>
    perfil = { ...perfil, name: b.name, email: b.email, postalCode: b.postalCode, addressNumber: b.addressNumber, phone: b.phone, document: '***.***.' + b.cpfCnpj.slice(-5, -2) + '-' + b.cpfCnpj.slice(-2), complete: true }
    return HttpResponse.json({ message: 'Dados de cobrança salvos.', billingProfile: perfil })
  }),
  http.post('/api/billing/payment-method', async ({ request }) => {
    const b = (await request.json()) as { billingType: BillingType; consent?: boolean; card?: { number: string } }
    if (b.billingType === 'CREDIT_CARD' && !b.consent) {
      return HttpResponse.json({ message: 'Autorize a cobrança automática no cartão para continuar.' }, { status: 422 })
    }
    forma = {
      preferred: b.billingType,
      card: b.card ? { brand: 'VISA', last4: b.card.number.slice(-4) } : forma.card,
      authorizedAt: b.billingType === 'CREDIT_CARD' ? iso(0) : forma.authorizedAt,
    }
    return HttpResponse.json({ message: 'Pronto! As próximas mensalidades usarão a nova forma de pagamento.', paymentMethod: forma })
  }),
  // Escolher como pagar UMA fatura: troca só a forma disponível desta cobrança.
  http.post('/api/billing/invoices/:id/pay', async ({ params, request }) => {
    const b = (await request.json()) as { method: BillingType; consent?: boolean; card?: { number: string } }
    const id = String(params.id)
    const atual = faturas.find((x) => x.id === id)
    if (!atual) return HttpResponse.json({ message: 'Não encontrado.' }, { status: 404 })
    const evento = (type: string, extra: Partial<NonNullable<Invoice['history']>[number]> = {}) =>
      ({ type, fromMethod: null, toMethod: null, card: null, actor: 'tenant_owner', message: null, at: iso(0), ...extra })
    const aceita = b.method === 'PIX' ? ['PIX', 'BOLETO', 'UNDEFINED'] : b.method === 'BOLETO' ? ['BOLETO', 'UNDEFINED'] : ['CREDIT_CARD']
    const historico = [...(atual.history ?? [])]
    if (!aceita.includes(atual.availableMethod ?? '')) {
      historico.push(evento('method_changed', { fromMethod: atual.availableMethod, toMethod: b.method }))
    }
    if (b.method === 'CREDIT_CARD') {
      if (!b.consent) return HttpResponse.json({ message: 'Confirme a autorização da cobrança desta fatura no cartão.' }, { status: 422 })
      const card = { brand: 'VISA', last4: b.card ? b.card.number.slice(-4) : forma.card?.last4 ?? '0000' }
      historico.push(evento('card_attempt', { card }), evento('payment_confirmed', { toMethod: 'CREDIT_CARD', card, actor: 'system' }))
      pagar(id, 'CREDIT_CARD')
      faturas = faturas.map((f) => (f.id === id ? { ...f, paidCard: card, history: historico } : f))
      return HttpResponse.json({ state: 'paid', message: 'Pagamento confirmado. Obrigado!', invoice: faturas.find((x) => x.id === id) })
    }
    faturas = faturas.map((f) => (f.id === id ? { ...f, availableMethod: b.method, history: historico } : f))
    return HttpResponse.json({ state: 'ready', message: b.method === 'PIX' ? 'Use o QR Code ou o PIX copia e cola abaixo.' : 'Boleto pronto. A compensação leva até 3 dias úteis.', invoice: faturas.find((x) => x.id === id) })
  }),
]
