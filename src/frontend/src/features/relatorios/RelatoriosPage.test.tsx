import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router-dom'
import { relatoriosClientesDeExemplo } from '@/mocks/relatoriosClientes'
import { relatoriosPainelDeExemplo } from '@/mocks/relatoriosPainel'
import type { RelatorioClientesId } from './clientes/api'
import { RelatoriosPage } from './RelatoriosPage'

const h = vi.hoisted(() => ({ acesso: null as unknown, baixar: vi.fn(), pedidos: [] as string[] }))
vi.mock('./api', () => ({
  useRelatorios: () => ({ data: h.acesso, isError: false }),
  useRelatorioPainel: (grupo: string, id: string) => {
    h.pedidos.push(`${grupo}/${id}`)
    const dados = (relatoriosPainelDeExemplo() as unknown as Record<string, Record<string, unknown>>)[grupo][id]
    return { data: dados, isLoading: false, isError: false, error: null, refetch: vi.fn() }
  },
}))
vi.mock('./clientes/api', () => ({
  useRelatorioClientes: (id: RelatorioClientesId) => {
    h.pedidos.push(`clientes/${id}`)
    return { data: relatoriosClientesDeExemplo()[id], isLoading: false, isError: false, error: null, refetch: vi.fn() }
  },
  useRegistrarContato: () => ({ mutate: vi.fn(), isPending: false }),
}))
vi.mock('@/lib/csv', () => ({ baixarCsv: h.baixar }))
vi.mock('recharts', () => {
  const Nada = () => null
  return { ResponsiveContainer: Nada, BarChart: Nada, Bar: Nada, LineChart: Nada, Line: Nada, AreaChart: Nada, Area: Nada, CartesianGrid: Nada, Tooltip: Nada, XAxis: Nada, YAxis: Nada, ReferenceDot: Nada }
})

function abrir(endereco = '/admin/relatorios') {
  render(
    <MemoryRouter initialEntries={[endereco]}>
      <RelatoriosPage />
    </MemoryRouter>,
  )
  return userEvent.setup()
}

describe('RelatoriosPage', () => {
  beforeEach(() => {
    h.pedidos = []
    try {
      localStorage.clear()
    } catch {
      // sem armazenamento no ambiente de teste
    }
  })
  afterEach(() => {
    h.acesso = null
    vi.clearAllMocks()
  })

  it('sem relatórios avançados: Clientes, Assinaturas e Produtos mostram o cadeado e não buscam nada', async () => {
    h.acesso = { periodo: { de: '2026-10-01', ate: '2026-10-31' }, avancado: false, bloqueados: ['clientes', 'assinaturas', 'produtos'] }
    const user = abrir()

    expect(screen.getAllByLabelText('Relatório avançado')).toHaveLength(3)
    expect(screen.queryByRole('tab', { name: /No-show/ })).toBeNull()
    await user.click(screen.getByRole('tab', { name: /Produtos/ }))

    expect(screen.getByText('Relatórios de produtos')).toBeInTheDocument()
    expect(screen.getByText(/altere o plano da barbearia para liberar/)).toBeInTheDocument()
    expect(screen.getByRole('button', { name: /Exportar CSV/ })).toBeDisabled()
    expect(h.pedidos.filter((p) => p.startsWith('produtos/'))).toHaveLength(0)
  })

  it('abre em Faturamento, troca de grupo e exporta a subaba aberta', async () => {
    h.acesso = { periodo: { de: '2026-10-01', ate: '2026-10-31' }, avancado: true, bloqueados: [] }
    const user = abrir()

    expect(screen.queryByLabelText('Relatório avançado')).toBeNull()
    expect(screen.getByRole('navigation', { name: 'Relatórios de faturamento' })).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: /Exportar CSV/ }))
    expect(h.baixar).toHaveBeenLastCalledWith(expect.stringMatching(/^faturamento-resumo_\d{4}-\d{2}\.csv$/), expect.arrayContaining(['Mês', 'Receita']), expect.any(Array))

    await user.click(screen.getByRole('tab', { name: 'Clientes' }))
    expect(screen.getByText('Situação da carteira')).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: /Exportar CSV/ }))
    expect(h.baixar).toHaveBeenLastCalledWith(expect.stringMatching(/^clientes-panorama_/), expect.any(Array), expect.any(Array))
    expect(localStorage.getItem('navalha-relatorios-grupo')).toBe('clientes')
  })

  it('o link de Despesas abre direto no Lucro', () => {
    h.acesso = { periodo: { de: '2026-10-01', ate: '2026-10-31' }, avancado: true, bloqueados: [] }
    abrir('/admin/relatorios?grupo=faturamento&aba=lucro')

    expect(screen.getByRole('button', { name: 'Lucro' })).toHaveAttribute('aria-current', 'page')
    expect(screen.getByRole('heading', { name: 'De onde veio e para onde foi' })).toBeInTheDocument()
    expect(h.pedidos).toContain('faturamento/lucro')
  })

  it('relatório avançado espera saber o que o plano libera antes de buscar', async () => {
    h.acesso = undefined
    try {
      localStorage.setItem('navalha-relatorios-grupo', 'assinaturas')
    } catch {
      // sem armazenamento: o teste ainda vale para o padrão
    }
    abrir()

    expect(screen.getByLabelText('Carregando relatório')).toBeInTheDocument()
    expect(h.pedidos.filter((p) => p.startsWith('assinaturas/'))).toHaveLength(0)
  })
})
