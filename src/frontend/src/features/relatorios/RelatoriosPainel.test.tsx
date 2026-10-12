import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router-dom'
import { relatoriosPainelDeExemplo } from '@/mocks/relatoriosPainel'
import { RelatoriosAssinaturas } from './assinaturas/RelatoriosAssinaturas'
import { RelatoriosComissoes } from './comissoes/RelatoriosComissoes'
import { RelatoriosFaturamento } from './faturamento/RelatoriosFaturamento'
import { RelatoriosOcupacao } from './ocupacao/RelatoriosOcupacao'
import { RelatoriosProdutos } from './produtos/RelatoriosProdutos'

const h = vi.hoisted(() => ({ pedidos: [] as { grupo: string; id: string; profissional?: string | null }[] }))

vi.mock('./api', () => ({
  useRelatorioPainel: (grupo: string, id: string, _de: string, _ate: string, opcoes: { profissional?: string | null } = {}) => {
    h.pedidos.push({ grupo, id, profissional: opcoes.profissional })
    const dados = (relatoriosPainelDeExemplo() as unknown as Record<string, Record<string, unknown>>)[grupo][id]
    return { data: dados, isLoading: false, isError: false, error: null, refetch: vi.fn() }
  },
}))
// Os gráficos não desenham no jsdom (sem tamanho); os testes olham os números.
vi.mock('recharts', () => {
  const Nada = () => null
  return { ResponsiveContainer: Nada, BarChart: Nada, Bar: Nada, LineChart: Nada, Line: Nada, CartesianGrid: Nada, Tooltip: Nada, XAxis: Nada, YAxis: Nada }
})

function montar(ui: React.ReactElement) {
  const onCsv = vi.fn()
  render(<MemoryRouter>{ui}</MemoryRouter>)
  return { onCsv, user: userEvent.setup() }
}

const props = { de: '2026-10-01', ate: '2026-10-31' }
const subaba = (rotulo: string, nome: string) => within(screen.getByRole('navigation', { name: rotulo })).getByRole('button', { name: nome })

describe('Relatórios › Faturamento, Ocupação, Comissões, Assinaturas e Produtos', () => {
  beforeEach(() => {
    h.pedidos = []
    try {
      localStorage.clear()
    } catch {
      // sem armazenamento no ambiente de teste
    }
  })
  afterEach(() => vi.clearAllMocks())

  it('Faturamento: todas as abas abrem e o resumo informa o CSV', async () => {
    const onCsv = vi.fn()
    const { user } = montar(<RelatoriosFaturamento {...props} onCsv={onCsv} />)

    expect(screen.getByText('Receita do período')).toBeInTheDocument()
    expect(screen.getAllByText('R$ 48.680,00').length).toBeGreaterThan(0)
    expect(onCsv).toHaveBeenLastCalledWith(expect.objectContaining({ nome: 'faturamento-resumo' }))

    const esperado: [string, string][] = [
      ['Lucro', 'De onde veio e para onde foi'],
      ['Dia a dia', 'Acumulado no período'],
      ['Serviços e produtos', 'Combinações mais pedidas'],
      ['Formas de pagamento', 'Participação'],
      ['Caixa', 'Sangrias e suprimentos'],
      ['A receber', 'Período até agora'],
    ]
    for (const [nome, titulo] of esperado) {
      await user.click(subaba('Relatórios de faturamento', nome))
      expect(screen.getByRole('heading', { name: titulo })).toBeInTheDocument()
    }
    expect(localStorage.getItem('navalha-relatorios-faturamento-aba')).toBe('receber')
  })

  it('Faturamento › Caixa: filtra só os fechamentos com diferença', async () => {
    const { user } = montar(<RelatoriosFaturamento {...props} onCsv={vi.fn()} />)
    await user.click(subaba('Relatórios de faturamento', 'Caixa'))

    const tabela = () => screen.getByRole('heading', { name: 'Fechamentos' }).closest('section')!
    expect(within(tabela()).getAllByText('Bateu')).toHaveLength(3)
    await user.click(screen.getByRole('button', { name: 'Só com diferença' }))
    expect(within(tabela()).queryByText('Bateu')).toBeNull()
    expect(within(tabela()).getAllByText(/− R\$/)).toHaveLength(3)
  })

  it('Ocupação: todas as abas abrem; Próximos dias monta o texto para divulgar', async () => {
    const { user } = montar(<RelatoriosOcupacao {...props} onCsv={vi.fn()} />)
    expect(screen.getByText('Horas vendidas')).toBeInTheDocument()

    for (const [nome, titulo] of [
      ['Mapa da semana', 'Ocupação por dia e hora'],
      ['Antecedência', 'Como a agenda de cada dia enche'],
      ['Horas perdidas', 'Por motivo'],
      ['Próximos dias', 'Texto para divulgar'],
    ] as const) {
      await user.click(subaba('Relatórios de ocupação', nome))
      expect(screen.getByRole('heading', { name: titulo })).toBeInTheDocument()
    }
    expect(screen.getByText(/Ainda temos horários hoje: 10h, 15h30 com Caio; 10h30, 11h, 16h com André; 14h, 17h30 com Diego/)).toBeInTheDocument()
  })

  it('Ocupação › Mapa: filtra por profissional', async () => {
    const { user } = montar(<RelatoriosOcupacao {...props} onCsv={vi.fn()} />)
    await user.click(subaba('Relatórios de ocupação', 'Mapa da semana'))

    await user.click(screen.getByRole('button', { name: 'André Luz' }))
    expect(screen.getByRole('button', { name: 'André Luz' })).toHaveAttribute('aria-pressed', 'true')
    expect(screen.getByRole('heading', { name: 'Onde sobra espaço' })).toBeInTheDocument()
  })

  it('Comissões: abas abrem e o extrato busca o profissional escolhido', async () => {
    const { user } = montar(<RelatoriosComissoes {...props} onCsv={vi.fn()} />)
    expect(screen.getByRole('heading', { name: 'Comissão por profissional' })).toBeInTheDocument()

    await user.click(subaba('Relatórios de comissões', 'Extrato do profissional'))
    expect(screen.getByRole('heading', { name: 'Atendimentos' })).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Rafael Torres · 214' }))
    expect(h.pedidos.at(-1)).toEqual({ grupo: 'comissoes', id: 'extrato', profissional: 'b1' })

    await user.click(subaba('Relatórios de comissões', 'Por serviço'))
    expect(screen.getByRole('heading', { name: 'Fica com a casa' })).toBeInTheDocument()
    await user.click(subaba('Relatórios de comissões', 'Desempenho da equipe'))
    expect(screen.getByRole('heading', { name: 'Lado a lado' })).toBeInTheDocument()
  })

  it('Assinaturas: abas abrem; atrasadas têm WhatsApp com mensagem pronta', async () => {
    const { user } = montar(<RelatoriosAssinaturas {...props} bloqueado={false} onCsv={vi.fn()} />)
    expect(screen.getByRole('heading', { name: 'Receita recorrente por mês' })).toBeInTheDocument()

    await user.click(subaba('Relatórios de assinaturas', 'Cobranças'))
    const link = screen.getByRole('link', { name: 'Chamar Sérgio Tavares no WhatsApp' })
    expect(decodeURIComponent(link.getAttribute('href') ?? '')).toContain('porque o cartão foi recusado')

    await user.click(subaba('Relatórios de assinaturas', 'Rentabilidade dos planos'))
    expect(screen.getByRole('heading', { name: 'Usam mais do que pagam' })).toBeInTheDocument()
    await user.click(subaba('Relatórios de assinaturas', 'Permanência'))
    expect(screen.getByRole('heading', { name: 'Continuam assinando' })).toBeInTheDocument()
  })

  it('Produtos: abas abrem; o estoque começa nos que pedem atenção', async () => {
    const onCsv = vi.fn()
    const { user } = montar(<RelatoriosProdutos {...props} bloqueado={false} onCsv={onCsv} />)
    expect(screen.getByRole('heading', { name: 'Mais vendidos' })).toBeInTheDocument()

    await user.click(subaba('Relatórios de produtos', 'Estoque'))
    expect(screen.getByText('Óleo para barba')).toBeInTheDocument()
    expect(screen.queryByText('Cera modeladora')).toBeNull()
    expect(onCsv).toHaveBeenLastCalledWith(expect.objectContaining({ nome: 'produtos-lista-de-compras' }))
    await user.click(screen.getByRole('button', { name: 'Todos' }))
    expect(screen.getByText('Cera modeladora')).toBeInTheDocument()

    for (const [nome, titulo] of [
      ['Margem', 'Margem por produto'],
      ['Parados', 'Sem venda há 60 dias ou mais'],
      ['Venda por profissional', 'Receita de produtos'],
    ] as const) {
      await user.click(subaba('Relatórios de produtos', nome))
      expect(screen.getByRole('heading', { name: titulo })).toBeInTheDocument()
    }
  })

  it('Assinaturas e Produtos fora do plano: explicam e não buscam nada', () => {
    montar(
      <>
        <RelatoriosAssinaturas {...props} bloqueado onCsv={vi.fn()} />
        <RelatoriosProdutos {...props} bloqueado onCsv={vi.fn()} />
      </>,
    )
    expect(screen.getByText('Relatórios de assinaturas')).toBeInTheDocument()
    expect(screen.getByText('Relatórios de produtos')).toBeInTheDocument()
    expect(h.pedidos).toHaveLength(0)
  })
})
