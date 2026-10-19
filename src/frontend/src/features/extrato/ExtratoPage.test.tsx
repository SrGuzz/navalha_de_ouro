import { seedAuthState } from '@/test/auth-fixture'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { MemoryRouter } from 'react-router-dom'
import { stubBrowserApis } from '@/features/landing/test-utils'
import { ExtratoCliente, ExtratoPage } from './ExtratoPage'
import type { Lancamento } from './api'

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } })
}

const l = (o: Partial<Lancamento> & Pick<Lancamento, 'id' | 'tipo' | 'titulo' | 'valor'>): Lancamento => ({
  detalhe: null, sentido: 'saida', status: 'pago', metodo: 'pix', data: '2026-09-20T15:00:00Z', vencimento: null, partes: [], ...o,
})

const RESUMO = { desde: '2025-10-07', pago: '219.90', estornado: '30.00', liquido: '189.90', emAberto: { quantidade: 1, valor: '89.90' } }

const PAGINA_1 = [
  l({ id: 'com_1', tipo: 'presencial', titulo: 'Atendimento na barbearia', valor: '50.00', metodo: 'misto', data: '2026-10-02T15:00:00Z', detalhe: 'Rafael · 2× Pomada', partes: [{ metodo: 'pix', valor: '30.00' }, { metodo: 'dinheiro', valor: '20.00' }] }),
  l({ id: 'est_1', tipo: 'estorno', titulo: 'Estorno · Sobrancelha', valor: '30.00', sentido: 'entrada', status: 'estornado', metodo: 'cartao', data: '2026-09-28T15:00:00Z', ...{refundStatus: 'completed', refundConfirmedAmount: '30.00'} }),
  l({ id: 'ass_1', tipo: 'assinatura', titulo: 'Assinatura Plano Ouro', valor: '89.90', status: 'vencido', metodo: 'cartao', data: '2026-09-05T12:00:00Z', vencimento: '2026-09-05' }),
]
const PAGINA_2 = [l({ id: 'pag_antigo', tipo: 'servico', titulo: 'Corte antigo', valor: '45.00', data: '2026-08-10T15:00:00Z' })]

let urls: string[] = []

function stubFetch(vazio = false) {
  vi.stubGlobal('fetch', vi.fn(async (url: string) => {
    urls.push(url)
    if (vazio) return json({ resumo: { ...RESUMO, pago: '0.00', estornado: '0.00', liquido: '0.00', emAberto: { quantidade: 0, valor: '0.00' } }, data: [], meta: { currentPage: 1, lastPage: 1, perPage: 20, total: 0 } })
    const pagina = Number(new URL(url, 'http://x').searchParams.get('page'))
    return json({ resumo: RESUMO, data: pagina === 2 ? PAGINA_2 : PAGINA_1, meta: { currentPage: pagina, lastPage: 2, perPage: 20, total: 4 } })
  }))
}

function renderPage() {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  return render(
    <QueryClientProvider client={qc}>
      <MemoryRouter>
        <ExtratoPage />
      </MemoryRouter>
    </QueryClientProvider>,
  )
}

describe('ExtratoPage', () => {
  beforeEach(() => {
    stubBrowserApis({ reducedMotion: true })
    urls = []
    seedAuthState({ clienteToken: 'c', cliente: { id: 'c1', nome: 'Thiago' } as never })
    window.history.pushState({}, '', '/conta/extrato')
  })
  afterEach(() => vi.unstubAllGlobals())

  it('mostra resumo, meses e lançamentos com sinal de saída/entrada', async () => {
    stubFetch()
    renderPage()

    expect(await screen.findByText('Total gasto nos últimos 12 meses')).toBeInTheDocument()
    expect(screen.getByText('R$ 189,90')).toBeInTheDocument()
    expect(screen.getByRole('heading', { name: /Outubro de 2026/ })).toBeInTheDocument()
    expect(screen.getByRole('heading', { name: /Setembro de 2026/ })).toBeInTheDocument()

    const balcao = screen.getByRole('button', { name: /Atendimento na barbearia/ })
    expect(within(balcao).getByText('− R$ 50,00')).toBeInTheDocument()
    expect(within(screen.getByRole('button', { name: /Estorno · Sobrancelha/ })).getByText('+ R$ 30,00')).toBeInTheDocument()
    // Mensalidade vencida: sem sinal (não saiu dinheiro) e com a situação visível.
    const vencida = screen.getByRole('button', { name: /Assinatura Plano Ouro/ })
    expect(within(vencida).getByText('Vencido')).toBeInTheDocument()
    expect(within(vencida).getByText('R$ 89,90')).toBeInTheDocument()
  })

  it('abre o detalhe com as formas do pagamento dividido', async () => {
    const user = userEvent.setup()
    stubFetch()
    renderPage()

    const balcao = await screen.findByRole('button', { name: /Atendimento na barbearia/ })
    await user.click(balcao)
    expect(balcao).toHaveAttribute('aria-expanded', 'true')
    expect(screen.getByText('Pago na barbearia')).toBeInTheDocument()
    expect(screen.getByText('Rafael · 2× Pomada')).toBeInTheDocument()
    expect(screen.getByText('Dinheiro')).toBeInTheDocument()
    expect(screen.getByText('R$ 20,00')).toBeInTheDocument()
  })

  it('filtra pelo tipo e carrega lançamentos anteriores', async () => {
    const user = userEvent.setup()
    stubFetch()
    renderPage()

    await user.click(await screen.findByRole('button', { name: 'Carregar lançamentos anteriores' }))
    expect(await screen.findByText('Corte antigo')).toBeInTheDocument()
    expect(urls.some((u) => u.includes('page=2'))).toBe(true)
    expect(screen.queryByRole('button', { name: 'Carregar lançamentos anteriores' })).not.toBeInTheDocument()

    await user.click(screen.getByRole('tab', { name: 'Assinatura' }))
    expect(screen.getByRole('tab', { name: 'Assinatura' })).toHaveAttribute('aria-selected', 'true')
    await screen.findAllByText('Assinatura Plano Ouro')
    expect(urls.some((u) => u.includes('tipo=assinatura&page=1'))).toBe(true)
  })

  it('estado vazio', async () => {
    stubFetch(true)
    renderPage()
    expect(await screen.findByText('Nenhum pagamento por aqui ainda')).toBeInTheDocument()
  })

  it.each([false, true])('cliente/painel=%s: solicitação não vira entrada ou total devolvido, legado fica em verificação', async (painel) => {
    const rows = [
      ...(['requested', 'pending', 'failed'] as const).map((refundStatus) => l({id: refundStatus, tipo: 'servico', titulo: `Corte ${refundStatus}`, valor: '50.00', refundStatus, refundAmount: '50.00', refundConfirmedAmount: '0.00', refundRequestedAt: '2026-09-20T15:00:00Z', refundAcceptedAt: '2026-09-21T15:00:00Z'})),
      l({id: 'legacy', tipo: 'estorno', titulo: 'Estorno legado', valor: '50.00', sentido: 'entrada', status: 'estornado', ...{refundStatus: 'pending', refundNeedsVerification: true}}),
      l({id: 'partial', tipo: 'servico', titulo: 'Corte parcial', valor: '50.00', refundStatus: 'pending', refundAmount: '40.00', refundConfirmedAmount: '20.00', refundAcceptedAt: '2026-09-21T15:00:00Z', refundNeedsVerification: true}),
      l({id: 'done', tipo: 'estorno', titulo: 'Estorno confirmado', valor: '20.00', sentido: 'entrada', status: 'estornado', ...{refundStatus: 'completed', refundConfirmedAmount: '20.00', refundCompletedAt: '2026-09-22T15:00:00Z'}}),
    ]
    const urls: string[] = []
    vi.stubGlobal('fetch', vi.fn(async (url: string) => {
      urls.push(url)
      return json({resumo: {...RESUMO, estornado: '20.00', liquido: '199.90'}, data: rows, meta: {currentPage: 1, lastPage: 1, total: rows.length}})
    }))
    const qc = new QueryClient({defaultOptions: {queries: {retry: false}}})
    render(<QueryClientProvider client={qc}><MemoryRouter><ExtratoCliente painel={painel} clienteId={painel ? 'c1' : undefined} /></MemoryRouter></QueryClientProvider>)
    const user = userEvent.setup()
    const requested = await screen.findByRole('button', {name: /Corte requested/})
    expect(within(requested).getByText('Estorno solicitado')).toBeInTheDocument()
    expect(within(requested).getByText('− R$ 50,00')).not.toHaveClass('text-green')
    await user.click(requested)
    expect(screen.getByText('Solicitado em')).toBeInTheDocument()
    expect(screen.getByText('Aceito pelo provedor em')).toBeInTheDocument()
    expect(screen.queryByText('Devolvido em')).not.toBeInTheDocument()
    expect(screen.queryByText('Confirmado em')).not.toBeInTheDocument()
    expect(screen.getAllByText('Aguardando confirmação do estorno')).toHaveLength(2)
    expect(screen.getByText('Estorno falhou')).toBeInTheDocument()
    const legacy = screen.getByRole('button', {name: /Estorno legado/})
    expect(within(legacy).getByText('Estorno em verificação')).toBeInTheDocument()
    expect(within(legacy).queryByText('+ R$ 50,00')).not.toBeInTheDocument()
    await user.click(legacy)
    expect(screen.queryByText('Devolvido em')).not.toBeInTheDocument()
    expect(screen.getByText(/valores históricos.*verificação/i)).toBeInTheDocument()
    expect(screen.getAllByText('+ R$ 20,00')).toHaveLength(1)
    await user.click(screen.getByRole('button', {name: /Corte parcial/}))
    expect(within(screen.getByRole('button', {name: /Corte parcial/})).getByText('Aguardando confirmação do estorno')).toBeInTheDocument()
    expect(screen.getByText('Valor confirmado do estorno')).toBeInTheDocument()
    expect(screen.getAllByText('R$ 20,00').length).toBeGreaterThanOrEqual(2)
    await user.click(screen.getByRole('tab', {name: 'Estornos'}))
    await waitFor(() => expect(urls.at(-1)).toContain('tipo=estornos'))
    expect(urls[0]).toContain(painel ? '/api/clientes/c1/extrato' : '/api/cliente/extrato')
    const resumo = screen.getByRole('region', {name: 'Resumo dos últimos 12 meses'})
    expect(within(resumo).getByText('Estornos registrados')).toBeInTheDocument()
    expect(within(resumo).getByText('R$ 20,00')).toHaveClass('text-ink')
    expect(within(resumo).getByText('R$ 20,00')).not.toHaveClass('text-green')
  })
})
