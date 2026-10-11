import { afterEach, describe, expect, it, vi } from 'vitest'
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router-dom'
import { relatoriosClientesDeExemplo } from '@/mocks/relatoriosClientes'
import type { RelatorioClientesId } from './clientes/api'
import { RelatoriosPage } from './RelatoriosPage'

const h = vi.hoisted(() => ({ data: null as unknown, baixar: vi.fn() }))
vi.mock('./api', () => ({ useRelatorios: () => ({ data: h.data }) }))
vi.mock('./clientes/api', () => ({
  useRelatorioClientes: (id: RelatorioClientesId) => ({ data: relatoriosClientesDeExemplo()[id], isLoading: false, isError: false, error: null, refetch: vi.fn() }),
  useRegistrarContato: () => ({ mutate: vi.fn(), isPending: false }),
}))
vi.mock('@/lib/csv', () => ({ baixarCsv: h.baixar }))
vi.mock('recharts', () => {
  const Nada = () => null
  return { ResponsiveContainer: Nada, BarChart: Nada, Bar: Nada, AreaChart: Nada, Area: Nada, CartesianGrid: Nada, Tooltip: Nada, XAxis: Nada, YAxis: Nada, ReferenceDot: Nada }
})

const basico = (titulo: string) => ({ chartTitle: titulo, bars: [{ label: 'Semana 1', val: 'R$ 100,00', pct: 100 }], tableTitle: 't', headers: ['a', 'b', 'c'], rows: [] })

function abrir() {
  render(
    <MemoryRouter>
      <RelatoriosPage />
    </MemoryRouter>,
  )
  return userEvent.setup()
}

afterEach(() => {
  h.data = null
  vi.clearAllMocks()
})

describe('RelatoriosPage — relatórios avançados pelo plano', () => {
  it('sem o recurso: aba avançada mostra cadeado e explicação, sem dados de exemplo', async () => {
    h.data = {
      periodo: { de: '2026-09-01', ate: '2026-09-30' },
      faturamento: basico('Faturamento por semana'), comissoes: basico('Comissões por barbeiro'), ocupacao: basico('Atendimentos por barbeiro'),
      avancado: false, bloqueados: ['clientes', 'assinaturas', 'produtos', 'noshow'],
    }
    const user = abrir()

    // "No-show" agora fica dentro de Clientes: três abas avançadas no topo.
    expect(screen.getAllByLabelText('Relatório avançado')).toHaveLength(3)
    expect(screen.queryByRole('button', { name: /No-show/ })).toBeNull()
    await user.click(screen.getByRole('button', { name: /Clientes/ }))

    expect(screen.getByText(/quem passou do tempo de costume/)).toBeInTheDocument()
    expect(screen.getByText(/altere o plano da barbearia para liberar/)).toBeInTheDocument()
    expect(screen.getByRole('button', { name: /Exportar CSV/ })).toBeDisabled()
  })

  it('com o recurso: Clientes abre as subabas com os dados reais e exporta a aba aberta', async () => {
    h.data = { periodo: { de: '2026-09-01', ate: '2026-09-30' }, faturamento: basico('Faturamento por semana'), avancado: true }
    const user = abrir()

    expect(screen.queryByLabelText('Relatório avançado')).toBeNull()
    await user.click(screen.getByRole('button', { name: /Clientes/ }))
    expect(screen.getByRole('navigation', { name: 'Relatórios de clientes' })).toBeInTheDocument()
    expect(screen.getByText('Situação da carteira')).toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: /Exportar CSV/ }))
    expect(h.baixar).toHaveBeenCalledWith(expect.stringMatching(/^clientes-panorama_\d{4}-\d{2}\.csv$/), expect.arrayContaining(['Mês']), expect.any(Array))

    // Voltar a uma aba do topo exporta a tabela dela, como antes.
    await user.click(screen.getByRole('button', { name: 'Faturamento' }))
    await user.click(screen.getByRole('button', { name: /Exportar CSV/ }))
    expect(h.baixar).toHaveBeenLastCalledWith('relatorio_faturamento.csv', ['a', 'b', 'c'], [])
  })
})
