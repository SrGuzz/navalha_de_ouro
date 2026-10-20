import { afterEach, describe, expect, it, vi } from 'vitest'
import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router-dom'
import { format } from 'date-fns'
import { ptBR } from 'date-fns/locale'
import type { DespesasDoMes } from './api'
import { DespesasPage } from './DespesasPage'

// O mês aberto é o atual: os dados de teste ficam nele.
const MES = format(new Date(), 'yyyy-MM')
const NOME = format(new Date(), "MMMM 'de' yyyy", { locale: ptBR }).replace(/^\w/, (c) => c.toUpperCase())

const h = vi.hoisted(() => ({ atualizar: vi.fn(), excluir: vi.fn(), lancar: vi.fn(), dados: null as unknown }))

vi.mock('./api', () => ({
  useDespesas: () => ({ data: h.dados, isError: false }),
  useAtualizarDespesa: () => ({ mutate: h.atualizar, isPending: false }),
  useExcluirDespesa: () => ({ mutate: h.excluir, isPending: false }),
  useExcluirFixa: () => ({ mutate: vi.fn(), isPending: false }),
  useLancarFixas: () => ({ mutate: h.lancar, isPending: false }),
}))
vi.mock('./DespesaDialog', () => ({ DespesaDialog: ({ open, despesa }: { open: boolean; despesa: { descricao: string } | null }) => (open ? <div>Formulário {despesa?.descricao ?? 'novo'}</div> : null) }))
vi.mock('./DespesaFixaDialog', () => ({ DespesaFixaDialog: ({ open }: { open: boolean }) => (open ? <div>Formulário da fixa</div> : null) }))

function dados(): DespesasDoMes {
  return {
    mes: MES,
    hoje: `${MES}-15`,
    despesas: [
      { id: 'd1', data: `${MES}-03`, descricao: 'Conta de luz', categoria: 'contas', valor: 820, forma: 'pix', paga: true, situacao: 'paga', observacao: null, fixaId: null },
      { id: 'd2', data: `${MES}-10`, descricao: 'Aluguel', categoria: 'aluguel', valor: 6500, forma: 'boleto', paga: false, situacao: 'atrasada', observacao: null, fixaId: 'df1' },
      { id: 'd3', data: `${MES}-25`, descricao: 'Salário da recepção', categoria: 'pessoal', valor: 2100, forma: null, paga: false, situacao: 'a_pagar', observacao: 'Camila', fixaId: null },
    ],
    fixas: [
      { id: 'df1', descricao: 'Aluguel', categoria: 'aluguel', valor: 6500, dia: 10, forma: 'boleto', ativa: true, lancadaId: 'd2' },
      { id: 'df3', descricao: 'Contador', categoria: 'impostos', valor: 450, dia: 20, forma: 'pix', ativa: true, lancadaId: null },
      { id: 'df9', descricao: 'Antiga', categoria: 'outros', valor: 50, dia: 1, forma: null, ativa: false, lancadaId: null },
    ],
    totais: {
      total: 9420,
      pagas: 820,
      aPagar: { quantidade: 2, valor: 8600 },
      atrasadas: { quantidade: 1, valor: 6500 },
      porCategoria: [
        { categoria: 'aluguel', valor: 6500, quantidade: 1 },
        { categoria: 'pessoal', valor: 2100, quantidade: 1 },
        { categoria: 'contas', valor: 820, quantidade: 1 },
      ],
    },
    anterior: { mes: '2000-01', total: 8750 },
  }
}

function abrir() {
  h.dados = dados()
  render(
    <MemoryRouter>
      <DespesasPage />
    </MemoryRouter>,
  )
  return userEvent.setup()
}

describe('Despesas', () => {
  afterEach(() => vi.clearAllMocks())

  it('mostra o mês com totais, situação de cada conta e o link do lucro', () => {
    abrir()

    expect(screen.getByText('R$ 9.420,00')).toBeInTheDocument()
    expect(screen.getByText('1 atrasada · R$ 6.500,00')).toBeInTheDocument()
    expect(within(screen.getByText('Aluguel', { selector: 'tr span span' }).closest('tr')!).getByText('Atrasada')).toBeInTheDocument()
    expect(within(screen.getByText('Salário da recepção').closest('tr')!).getByText('A pagar')).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Ver o lucro do mês →' })).toHaveAttribute('href', `/admin/relatorios?grupo=faturamento&aba=lucro&mes=${MES}`)
  })

  it('marca como paga, exclui com confirmação e abre a edição', async () => {
    const user = abrir()

    await user.click(within(screen.getByText('Salário da recepção').closest('tr')!).getByRole('button', { name: /Paga/ }))
    expect(h.atualizar).toHaveBeenCalledWith({ id: 'd3', patch: { paga: true } }, expect.anything())

    await user.click(screen.getByRole('button', { name: 'Editar Aluguel' }))
    expect(screen.getByText('Formulário Aluguel')).toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: 'Excluir Conta de luz' }))
    expect(screen.getByText(/Conta de luz \(R\$ 820,00\) sai das despesas/)).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Excluir' }))
    expect(h.excluir).toHaveBeenCalledWith('d1', expect.anything())
  })

  it('lança as fixas pendentes do mês, uma ou todas', async () => {
    const user = abrir()

    expect(screen.getByText('Lançada')).toBeInTheDocument()
    expect(screen.getByText('Pausada')).toBeInTheDocument()
    expect(screen.getByText('Pausada').closest('li')).not.toHaveClass('opacity-60')
    await user.click(screen.getByRole('button', { name: `Lançar Contador em ${NOME}` }))
    expect(h.lancar).toHaveBeenLastCalledWith({ mes: MES, ids: ['df3'] }, expect.anything())

    await user.click(screen.getByRole('button', { name: `Lançar 1 em ${NOME.split(' ')[0].toLowerCase()}` }))
    expect(h.lancar).toHaveBeenLastCalledWith({ mes: MES, ids: undefined }, expect.anything())

    await user.click(screen.getByRole('button', { name: '+ Nova despesa fixa' }))
    expect(screen.getByText('Formulário da fixa')).toBeInTheDocument()
  })
})
