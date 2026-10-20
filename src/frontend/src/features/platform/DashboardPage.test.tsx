import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { PlatformDashboardPage } from './DashboardPage'

const h = vi.hoisted(() => ({ series: vi.fn() }))
vi.mock('./api', () => ({ getDashboardSeries: (g: string) => h.series(g) }))

function resposta(granularidade: 'dia' | 'mes') {
  const n = granularidade === 'dia' ? 3 : 2
  const labels = granularidade === 'dia' ? ['13/10', '14/10', '15/10'] : ['set/26', 'out/26']
  const arr = (v: number) => Array(n).fill(v)
  return {
    granularidade,
    buckets: labels.map((label, i) => ({ chave: String(i), label })),
    series: {
      tenantsNovos: [0, 1, 0].slice(0, n), tenantsTotal: arr(2), trialsIniciados: arr(1), cancelamentos: arr(0),
      faturasEmitidas: arr(99.9), faturasPagas: arr(99.9),
      mrr: [null, ...Array(n - 1).fill(199.9)], assinaturasAtivas: arr(1), trials: arr(1), pastDue: arr(0), suspensas: arr(0),
      tenantsAtivos: arr(2), tenantsInativos: arr(0), tenantsSuspensos: arr(0), tenantsCancelados: arr(0),
    },
    historicoDesde: '2026-10-14',
    atual: {
      tenants: { total: 2, ativos: 2, inativos: 0, suspensos: 0, cancelados: 0 },
      subscriptions: { total: 2, trialing: 1, active: 1, pastDue: 0, suspended: 0, canceled: 0 },
      invoices: { pending: 0, paid: 3 }, saasPlans: 3, mrr: '199.90',
    },
    porPlano: [{ plano: 'Premium', assinaturas: 1 }, { plano: 'Pro', assinaturas: 1 }],
  }
}

function renderPage() {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  return render(<QueryClientProvider client={qc}><PlatformDashboardPage /></QueryClientProvider>)
}

beforeEach(() => h.series.mockImplementation(async (g: 'dia' | 'mes') => resposta(g)))
afterEach(() => vi.clearAllMocks())

describe('PlatformDashboardPage — indicadores em gráficos', () => {
  it('mostra todos os indicadores como gráficos, por dia por padrão', async () => {
    renderPage()

    for (const titulo of ['Tenants', 'Novos tenants', 'MRR', 'Assinaturas', 'Trials e cancelamentos', 'Inadimplência', 'Faturas', 'Tenants por status', 'Assinaturas por plano']) {
      expect(await screen.findByRole('region', { name: titulo })).toBeInTheDocument()
    }
    expect(h.series).toHaveBeenCalledWith('dia')
    expect(within(screen.getByRole('region', { name: 'MRR' })).getByText(/R\$\s*199,90/)).toBeInTheDocument()
    expect(screen.getAllByText(/Histórico registrado desde 14\/10\/2026/).length).toBeGreaterThan(0)
  })

  it('usa os tokens secundários medidos no título e no detalhe dos cartões', async () => {
    renderPage()

    const tenants = await screen.findByRole('region', { name: 'Tenants' })
    expect(within(tenants).getByRole('heading', { name: 'Tenants' })).toHaveClass('text-muted-2')
    expect(within(tenants).getByText('2 ativos')).toHaveClass('text-muted-2')
  })

  it('alterna para por mês', async () => {
    const user = userEvent.setup()
    renderPage()
    await screen.findByRole('region', { name: 'MRR' })

    await user.click(screen.getByRole('button', { name: 'Por mês' }))

    expect(h.series).toHaveBeenLastCalledWith('mes')
    expect(await screen.findByText('Indicadores da plataforma nos últimos 12 meses')).toBeInTheDocument()
  })

  it('cada gráfico tem visão em tabela (sem dado aparece como —)', async () => {
    const user = userEvent.setup()
    renderPage()
    const mrr = await screen.findByRole('region', { name: 'MRR' })

    await user.click(within(mrr).getByRole('button', { name: 'Tabela' }))

    const tabela = within(mrr).getByRole('table')
    expect(within(tabela).getByText('15/10')).toBeInTheDocument()
    expect(within(tabela).getByText('—')).toBeInTheDocument() // 13/10 sem foto
    expect(within(tabela).getAllByText(/R\$\s*199,90/)).toHaveLength(2)
  })
})
