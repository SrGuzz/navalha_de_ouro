import { afterEach, describe, expect, it, vi } from 'vitest'
import { render, screen } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import type { DashboardData } from './api'
import { DashboardPage } from './DashboardPage'

const h = vi.hoisted(() => ({ painel: null as unknown }))

vi.mock('./api', () => ({ useDashboard: () => ({ data: h.painel, isLoading: false, isError: false }) }))
vi.mock('@/features/agenda/api', () => ({ useAgendamentos: () => ({ data: [] }) }))
vi.mock('@/features/catalogo/api', () => ({ useBarbeiros: () => ({ data: [] }) }))
// O gráfico não renderiza no jsdom (sem tamanho); o teste olha os números.
vi.mock('recharts', () => ({
  ResponsiveContainer: () => null, LineChart: () => null, Line: () => null, CartesianGrid: () => null, Tooltip: () => null, XAxis: () => null,
}))

function painel(over: Partial<DashboardData> = {}): DashboardData {
  return {
    kpis: {
      faturamentoMes: 1250, faturamentoMesAnterior: 1000, mrr: 320, assinantesAtivos: 4, novosAssinantesMes: 1,
      agendamentosHoje: 7, concluidosHoje: 3, ocupacaoHoje: 42.5, taxaNoShow30d: 5, taxaNoShowAnterior: 8, ticketMedio: 62.5,
    },
    serie: [{ data: '2026-10-08', avulso: 100, assinaturas: 0 }, { data: '2026-10-09', avulso: 60, assinaturas: 80 }],
    topServicos: [{ nome: 'Corte', qtd: 12 }, { nome: 'Barba', qtd: 6 }],
    alertas: [{ tipo: 'critico', titulo: 'Estoque baixo — 1 produto', descricao: 'Pomada abaixo do mínimo.', path: '/admin/estoque' }],
    ...over,
  }
}

function renderPage() {
  return render(
    <MemoryRouter>
      <DashboardPage />
    </MemoryRouter>,
  )
}

describe('DashboardPage — números da própria barbearia', () => {
  afterEach(() => {
    h.painel = null
  })

  it('mostra os indicadores calculados pelo servidor, com a comparação real', () => {
    h.painel = painel()
    renderPage()

    expect(screen.getByText('R$ 1.250,00')).toBeInTheDocument()
    expect(screen.getByText(/↑ 25% vs\. mesmo período do mês anterior/)).toBeInTheDocument()
    expect(screen.getByText('42,5%')).toBeInTheDocument()
    expect(screen.getByText(/↓ 3 p\.p\. vs\. 30 dias anteriores/)).toBeInTheDocument()
    expect(screen.getByText('Corte')).toBeInTheDocument()
    expect(screen.getByText('Estoque baixo — 1 produto')).toBeInTheDocument()
    // Nada do antigo exemplo fixo.
    expect(screen.queryByText('R$ 48.230')).toBeNull()
  })

  it('barbearia nova: estados vazios em vez de números inventados', () => {
    h.painel = painel({
      kpis: {
        faturamentoMes: 0, faturamentoMesAnterior: 0, mrr: 0, assinantesAtivos: 0, novosAssinantesMes: 0,
        agendamentosHoje: 0, concluidosHoje: 0, ocupacaoHoje: null, taxaNoShow30d: null, taxaNoShowAnterior: null, ticketMedio: null,
      },
      serie: [{ data: '2026-10-09', avulso: 0, assinaturas: 0 }],
      topServicos: [],
      alertas: [],
    })
    renderPage()

    expect(screen.getByText(/Nenhum pagamento registrado nos últimos 30 dias/)).toBeInTheDocument()
    expect(screen.getByText('Nenhum atendimento concluído nos últimos 30 dias.')).toBeInTheDocument()
    expect(screen.getByText('Nenhum alerta agora.')).toBeInTheDocument()
    expect(screen.getByText('sem base no mês anterior')).toBeInTheDocument()
  })
})
