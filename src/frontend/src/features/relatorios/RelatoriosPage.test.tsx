import { afterEach, describe, expect, it, vi } from 'vitest'
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { RelatoriosPage } from './RelatoriosPage'

const h = vi.hoisted(() => ({ data: null as unknown }))
vi.mock('./api', () => ({ useRelatorios: () => ({ data: h.data }) }))

const basico = (titulo: string) => ({ chartTitle: titulo, bars: [{ label: 'Semana 1', val: 'R$ 100,00', pct: 100 }], tableTitle: 't', headers: ['a', 'b', 'c'], rows: [] })

afterEach(() => { h.data = null })

describe('RelatoriosPage — relatórios avançados pelo plano', () => {
  it('sem o recurso: aba avançada mostra cadeado e explicação, sem dados de exemplo', async () => {
    const user = userEvent.setup()
    h.data = {
      periodo: { de: '2026-09-01', ate: '2026-09-30' },
      faturamento: basico('Faturamento por semana'), comissoes: basico('Comissões por barbeiro'), ocupacao: basico('Atendimentos por barbeiro'),
      avancado: false, bloqueados: ['clientes', 'assinaturas', 'produtos', 'noshow'],
    }
    render(<RelatoriosPage />)

    expect(screen.getAllByLabelText('Relatório avançado')).toHaveLength(4)
    await user.click(screen.getByRole('button', { name: /Clientes/ }))

    expect(screen.getByText(/quem parou de vir há mais de 45 dias/)).toBeInTheDocument()
    expect(screen.getByText(/altere o plano da barbearia para liberar/)).toBeInTheDocument()
    expect(screen.queryByText('Dados de exemplo — este relatório ainda não é calculado dos dados reais.')).toBeNull()
    expect(screen.queryByText('Marcos Vieira')).toBeNull() // exemplo estático não aparece
    expect(screen.getByRole('button', { name: /Exportar CSV/ })).toBeDisabled()
  })

  it('com o recurso: mostra os dados reais do relatório de clientes', async () => {
    const user = userEvent.setup()
    h.data = {
      periodo: { de: '2026-09-01', ate: '2026-09-30' },
      faturamento: basico('Faturamento por semana'),
      clientes: {
        chartTitle: 'Clientes no período', bars: [{ label: 'Novos', val: '3 clientes', pct: 100 }],
        tableTitle: 'Chame de volta (sem vir há 45+ dias)', headers: ['Cliente', 'Última visita', 'Visitas'],
        rows: [['Ana Souza', '01/08/2026', '5']],
      },
      avancado: true,
    }
    render(<RelatoriosPage />)

    expect(screen.queryByLabelText('Relatório avançado')).toBeNull()
    await user.click(screen.getByRole('button', { name: /Clientes/ }))
    expect(screen.getByText('Ana Souza')).toBeInTheDocument()
    expect(screen.getByText('Chame de volta (sem vir há 45+ dias)')).toBeInTheDocument()
  })
})
