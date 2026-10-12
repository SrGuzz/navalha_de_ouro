import { afterEach, describe, expect, it, vi } from 'vitest'
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router-dom'
import type { Comanda } from '@/types/domain'
import { CaixaPage } from './CaixaPage'

const h = vi.hoisted(() => ({ comandas: [] as Comanda[], pagar: vi.fn() }))

vi.mock('./api', () => ({
  useComandas: () => ({ data: h.comandas }),
  useCaixa: () => ({ data: { aberto: true, abertoEm: '2026-10-15T11:00:00Z', totais: { pix: 0, dinheiro: 0, cartao: 0, credito: 0, total: 0 }, dinheiroEsperado: 0 } }),
  useRemoveComandaItem: () => ({ mutate: vi.fn() }),
  usePagarComanda: () => ({ mutate: h.pagar, isPending: false }),
}))
// Os diálogos têm as próprias consultas; aqui só importa o painel da comanda.
vi.mock('./NovaComandaDialog', () => ({ NovaComandaDialog: () => null }))
vi.mock('./AdicionarItemDialog', () => ({ AdicionarItemDialog: () => null }))
vi.mock('./PagamentoDialog', () => ({ PagamentoDialog: ({ open, total }: { open: boolean; total: number }) => (open ? <div>Receber {total}</div> : null) }))
vi.mock('./AbrirCaixaDialog', () => ({ AbrirCaixaDialog: () => null }))
vi.mock('./MovimentoCaixaDialog', () => ({ MovimentoCaixaDialog: () => null }))
vi.mock('./FecharCaixaDialog', () => ({ FecharCaixaDialog: () => null }))

function comanda(itens: Comanda['itens']): Comanda {
  return { id: 'cd1', numero: '7', clienteId: 'c1', clienteNome: 'Bruno Sales', barbeiroId: 'b1', barbeiroNome: 'Rafael Torres', status: 'aberta', assinante: false, itens } as Comanda
}

function abrir() {
  render(
    <MemoryRouter>
      <CaixaPage />
    </MemoryRouter>,
  )
  return userEvent.setup()
}

describe('Caixa › comanda', () => {
  afterEach(() => vi.clearAllMocks())

  it('serviço pago pelo site não entra no total e a comanda fecha sem cobrar', async () => {
    h.comandas = [comanda([{ id: 'i1', nome: 'Corte Degradê', tipo: 'servico', quantidade: 1, valor: 55, coberto: false, pagoOnline: true, observacao: 'Pago pelo site' }])]
    const user = abrir()

    expect(screen.getByText('Pago pelo site')).toBeInTheDocument()
    expect(screen.getByText('Pago')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Receber pagamento' })).toBeNull()
    await user.click(screen.getByRole('button', { name: 'Fechar comanda' }))
    expect(h.pagar).toHaveBeenCalledWith({ comandaId: 'cd1', pagamentos: [] }, expect.anything())
  })

  it('com algo a cobrar, abre o recebimento só do que falta', async () => {
    h.comandas = [
      comanda([
        { id: 'i1', nome: 'Corte Degradê', tipo: 'servico', quantidade: 1, valor: 55, coberto: false, pagoOnline: true },
        { id: 'i2', nome: 'Pomada', tipo: 'produto', quantidade: 2, valor: 30, coberto: false },
      ]),
    ]
    const user = abrir()

    expect(screen.queryByRole('button', { name: 'Fechar comanda' })).toBeNull()
    await user.click(screen.getByRole('button', { name: 'Receber pagamento' }))
    expect(screen.getByText('Receber 60')).toBeInTheDocument()
  })
})
