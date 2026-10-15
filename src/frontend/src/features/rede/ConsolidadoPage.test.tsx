import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router-dom'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { endOfMonth, format, startOfMonth, subMonths } from 'date-fns'
import { ptBR } from 'date-fns/locale'
import type { Consolidado } from './api'
import { ConsolidadoPage } from './ConsolidadoPage'

const h = vi.hoisted(() => ({ baixarCsv: vi.fn() }))
vi.mock('@/lib/csv', () => h)

const numeros = {
  faturamento: 1000, vendas: 20, ticketMedio: 50, minutosDisponiveis: 6000, minutosVendidos: 3000, ocupacao: 50,
  comissoes: 300, mrr: 200, assinaturasAtivas: 4,
}
const consolidado = (extra: Partial<Consolidado> = {}): Consolidado => ({
  periodo: { de: '2026-10-01', ate: '2026-10-31' },
  rede: { id: 'r1', nome: 'Rede Premium' },
  fusoUnico: true,
  fuso: 'America/Sao_Paulo',
  unidades: [
    { id: 'm', nome: 'Premium Centro', matriz: true, timezone: 'America/Sao_Paulo', ...numeros },
    {
      id: 'f', nome: 'Premium Shopping', matriz: false, timezone: 'America/Sao_Paulo',
      faturamento: 500, vendas: 5, ticketMedio: 100, minutosDisponiveis: 2000, minutosVendidos: 1900, ocupacao: 95,
      comissoes: 100, mrr: 0, assinaturasAtivas: 0,
    },
  ],
  // Recalculado pelos brutos: 4900/8000 = 61,3% (a média dos percentuais daria 72,5%).
  total: {
    faturamento: 1500, vendas: 25, ticketMedio: 60, minutosDisponiveis: 8000, minutosVendidos: 4900, ocupacao: 61.3,
    comissoes: 400, mrr: 200, assinaturasAtivas: 4,
  },
  ...extra,
})

type Resposta = { status?: number; body: unknown }
let respostas: { acesso: Resposta; consolidado: Resposta | ((url: string) => Resposta) }
const chamadas: string[] = []

function responder({ status = 200, body }: Resposta) {
  return new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } })
}

beforeAll(() => {
  // O Select do Radix usa estas APIs do navegador, que o jsdom não tem.
  Element.prototype.hasPointerCapture ??= () => false
  Element.prototype.releasePointerCapture ??= () => {}
  Element.prototype.scrollIntoView ??= () => {}
})

beforeEach(() => {
  h.baixarCsv.mockReset()
  chamadas.length = 0
  respostas = { acesso: { body: { pode: true } }, consolidado: { body: consolidado() } }
  vi.stubGlobal(
    'fetch',
    vi.fn(async (entrada: RequestInfo | URL) => {
      const url = String(entrada)
      chamadas.push(url)
      if (url.includes('/api/rede/consolidado/acesso')) return responder(respostas.acesso)
      if (url.includes('/api/rede/consolidado')) {
        const r = respostas.consolidado
        return responder(typeof r === 'function' ? r(url) : r)
      }
      return responder({ status: 404, body: { message: 'Não encontrado.' } })
    }),
  )
})

afterEach(() => vi.unstubAllGlobals())

function renderPagina() {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } })
  render(
    <QueryClientProvider client={qc}>
      <MemoryRouter>
        <ConsolidadoPage />
      </MemoryRouter>
    </QueryClientProvider>,
  )
  return qc
}

const pedidosDoRelatorio = () => chamadas.filter((u) => u.includes('/api/rede/consolidado?'))

describe('Consolidado da rede (painel da matriz)', () => {
  it('mostra uma linha por unidade, a linha de total e os cartões com o total do servidor', async () => {
    renderPagina()

    const tabela = await screen.findByRole('table')
    const linhas = within(tabela).getAllByRole('row')
    // cabeçalho + 2 unidades + total
    expect(linhas).toHaveLength(4)
    expect(within(linhas[1]).getByText('Premium Centro')).toBeInTheDocument()
    expect(within(linhas[1]).getByText('Matriz')).toBeInTheDocument()
    expect(within(linhas[2]).getByText('95%')).toBeInTheDocument()
    // Horas vendidas/disponíveis visíveis na linha (não só em title).
    expect(within(linhas[2]).getByText('31,7h de 33,3h')).toBeInTheDocument()
    expect(within(linhas[3]).getByText('Total da rede')).toBeInTheDocument()
    // Ocupação total vem pronta do servidor (brutos), nunca a média dos percentuais.
    expect(within(linhas[3]).getByText('61,3%')).toBeInTheDocument()
    expect(screen.queryByText('72,5%')).not.toBeInTheDocument()

    expect(screen.getByText('Faturamento da rede')).toBeInTheDocument()
    expect(screen.getByText('25 vendas')).toBeInTheDocument()
    // MRR e assinaturas são de hoje (relatório Recorrente), não do mês escolhido.
    expect(screen.getAllByText('MRR atual')).toHaveLength(2) // cartão + coluna
    expect(screen.getByText('4 assinaturas ativas hoje')).toBeInTheDocument()
    expect(within(linhas[0]).getByText('MRR atual')).toBeInTheDocument()
    expect(within(linhas[0]).getByText('Assinaturas ativas hoje')).toBeInTheDocument()
    expect(screen.getByText(/MRR e assinaturas ativas são de hoje/)).toBeInTheDocument()
    expect(screen.getByRole('heading', { name: 'Rede · Rede Premium' })).toBeInTheDocument()
    expect(screen.queryByRole('status')).not.toBeInTheDocument()

    const mes = startOfMonth(new Date())
    expect(pedidosDoRelatorio()).toEqual([
      `/api/rede/consolidado?de=${format(mes, 'yyyy-MM-dd')}&ate=${format(endOfMonth(mes), 'yyyy-MM-dd')}`,
    ])
  })

  it('exporta o CSV com as unidades e o total', async () => {
    const user = userEvent.setup()
    renderPagina()
    await screen.findByRole('table')

    await user.click(screen.getByRole('button', { name: /Exportar CSV/ }))
    expect(h.baixarCsv).toHaveBeenCalledTimes(1)
    const [arquivo, cabecalho, linhas] = h.baixarCsv.mock.calls[0]
    expect(arquivo).toBe(`rede-consolidado_${format(new Date(), 'yyyy-MM')}.csv`)
    expect(cabecalho[0]).toBe('Unidade')
    expect(cabecalho).toContain('MRR atual')
    expect(cabecalho).toContain('Assinaturas ativas hoje')
    expect(linhas).toHaveLength(3)
    expect(linhas[2]).toEqual(['Total da rede', 'America/Sao_Paulo', 1500, 25, 60, 8000, 4900, 61.3, 400, 200, 4])
  })

  it('nome de unidade que parece fórmula vai como texto no CSV, sem mudar a tabela nem os números', async () => {
    const user = userEvent.setup()
    const base = consolidado()
    const nomes = ['=HYPERLINK("http://x.test","clique")', '  +1+1', '\t@SOMA(A1)', '-2', 'Premium Centro']
    respostas.consolidado = {
      body: consolidado({
        unidades: nomes.map((nome, i) => ({ ...base.unidades[1], id: `u${i}`, nome, comissoes: -12.5 })),
      }),
    }
    renderPagina()
    // A tabela mostra o nome como foi cadastrado.
    expect(await screen.findByText('=HYPERLINK("http://x.test","clique")')).toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: /Exportar CSV/ }))
    const [, , linhas] = h.baixarCsv.mock.calls[0]
    expect(linhas.map((l: unknown[]) => l[0])).toEqual([
      `'=HYPERLINK("http://x.test","clique")`,
      `'  +1+1`,
      `'\t@SOMA(A1)`,
      `'-2`,
      'Premium Centro',
      'Total da rede',
    ])
    // Números negativos das métricas seguem números.
    expect(linhas[0][8]).toBe(-12.5)
  })

  it('com fusos diferentes mostra só por unidade, com aviso, sem total nem CSV de total', async () => {
    const user = userEvent.setup()
    const base = consolidado()
    respostas.consolidado = {
      body: consolidado({
        fusoUnico: false,
        fuso: null,
        total: null,
        unidades: [base.unidades[0], { ...base.unidades[1], timezone: 'America/Manaus' }],
      }),
    }
    renderPagina()

    expect(await screen.findByRole('status')).toHaveTextContent('fusos horários diferentes')
    const linhas = within(screen.getByRole('table')).getAllByRole('row')
    expect(linhas).toHaveLength(3)
    expect(screen.queryByText('Total da rede')).not.toBeInTheDocument()
    expect(screen.queryByText('Faturamento da rede')).not.toBeInTheDocument()
    expect(screen.getByText('America/Manaus')).toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: /Exportar CSV/ }))
    const [, , csv] = h.baixarCsv.mock.calls[0]
    expect(csv).toHaveLength(2)
    expect(csv.some((l: unknown[]) => l[0] === 'Total da rede')).toBe(false)
  })

  it('sem acesso liberado não pede os números', async () => {
    respostas.acesso = { body: { pode: false } }
    renderPagina()

    expect(await screen.findByText('Relatório da rede indisponível')).toBeInTheDocument()
    expect(pedidosDoRelatorio()).toEqual([])
    expect(screen.queryByRole('button', { name: /Exportar CSV/ })).not.toBeInTheDocument()
  })

  it('acesso retirado (403) esconde os números e limpa o que estava guardado', async () => {
    const user = userEvent.setup()
    const atual = format(new Date(), 'yyyy-MM')
    // O mês atual responde; o anterior já encontra o acesso retirado.
    respostas.consolidado = (url) =>
      url.includes(`de=${atual}`) ? { body: consolidado() } : { status: 403, body: { message: 'Seu acesso ao relatório da rede foi retirado.' } }
    const qc = renderPagina()
    await screen.findByRole('table')

    await user.click(screen.getByRole('combobox', { name: 'Mês do relatório' }))
    const anterior = format(subMonths(startOfMonth(new Date()), 1), 'yyyy-MM')
    const rotulo = format(subMonths(startOfMonth(new Date()), 1), "MMMM 'de' yyyy", { locale: ptBR })
    await user.click(await screen.findByRole('option', { name: rotulo.charAt(0).toUpperCase() + rotulo.slice(1) }))

    expect(await screen.findByText('Relatório da rede indisponível')).toBeInTheDocument()
    expect(screen.queryByRole('table')).not.toBeInTheDocument()
    expect(screen.queryByText('Premium Centro')).not.toBeInTheDocument()
    expect(qc.getQueryData(['rede', 'acesso-consolidado'])).toEqual({ pode: false })
    await waitFor(() => expect(qc.getQueryCache().findAll({ queryKey: ['rede', 'consolidado'] })).toHaveLength(0))
    expect(pedidosDoRelatorio().some((u) => u.includes(`de=${anterior}-01`))).toBe(true)
  })

  it('período recusado mostra o motivo do servidor', async () => {
    respostas.consolidado = { status: 422, body: { message: 'O período pode ter no máximo 366 dias.', errors: { ate: ['O período pode ter no máximo 366 dias.'] } } }
    renderPagina()

    expect(await screen.findByRole('alert')).toHaveTextContent('O período pode ter no máximo 366 dias.')
    expect(screen.queryByRole('table')).not.toBeInTheDocument()
    // 422 não é repetido nem retira o acesso.
    expect(pedidosDoRelatorio()).toHaveLength(1)
    expect(screen.queryByText('Relatório da rede indisponível')).not.toBeInTheDocument()
  })
})
