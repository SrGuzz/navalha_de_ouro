import { seedAuthState } from '@/test/auth-fixture'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { ApiError } from '@/lib/http'
import { useBookingStore } from './store'
import { CartaoPage } from './CartaoPage'

const fx = vi.hoisted(() => ({
  servico: { id: 's1', nome: 'Corte', duracaoMin: 30, preco: 50, comissaoPct: 0, tipo: 'servico', ativo: true, cobrePorAssinatura: false },
  cartoes: [] as Array<Record<string, unknown>>,
  metodos: { pix: true, cartao: true, valor: 50 } as { pix: boolean; cartao: boolean; valor: number },
  criar: vi.fn(),
  pagar: vi.fn(),
  addCard: vi.fn(),
  toastError: vi.fn(),
}))

vi.mock('@/features/catalogo/api', () => ({ useServicos: () => ({ data: [fx.servico] }) }))
vi.mock('@/features/agenda/api', () => ({ useCreateAgendamento: () => ({ mutate: fx.criar, isPending: false }) }))
vi.mock('@/features/assinaturas/api', () => ({
  useCustomerCards: () => ({ data: fx.cartoes }),
  useAddCustomerCard: () => ({ mutate: fx.addCard, isPending: false }),
}))
vi.mock('./payment-api', () => ({
  useMetodosPagamento: () => ({ data: fx.metodos }),
  pagarAgendamentoComCartao: (...args: unknown[]) => fx.pagar(...args),
}))
vi.mock('sonner', () => ({ toast: { error: fx.toastError, success: vi.fn(), info: vi.fn() } }))

const cartaoSalvo = { id: 'card1', brand: 'Visa', lastFour: '4444', expiryMonth: 5, expiryYear: 2030, holderName: 'CLIENTE', isDefault: true }

function renderPage() {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  return render(
    <QueryClientProvider client={qc}>
      <MemoryRouter initialEntries={['/agendar/cartao']}>
        <Routes>
          <Route path="/agendar/cartao" element={<CartaoPage />} />
          <Route path="/agendar/sucesso" element={<div>tela de sucesso</div>} />
          <Route path="/conta/extrato" element={<div>extrato do cliente</div>} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  )
}

describe('CartaoPage — pagamento do serviço no cartão', () => {
  beforeEach(() => {
    fx.cartoes = [cartaoSalvo]
    fx.metodos = { pix: true, cartao: true, valor: 50 }
    fx.criar.mockReset().mockImplementation((_p: unknown, opts: { onSuccess?: (a: { id: string }) => void }) => opts.onSuccess?.({ id: 'a1' }))
    fx.pagar.mockReset()
    fx.toastError.mockReset()
    useBookingStore.setState({ servicoId: 's1', barbeiroId: 'b1', dia: '2026-10-01', horario: '10:00', formaPagamento: undefined })
    seedAuthState({ cliente: { id: 'c1', nome: 'Cliente', telefone: '(11) 90000-0000', clienteDesde: '2023-01-01', visitas: 0, faltas: 0, fidelidadeSelos: 0, creditos: 0 } })
  })
  afterEach(() => vi.clearAllMocks())

  it('paga à vista com o cartão salvo e vai para a confirmação', async () => {
    fx.pagar.mockResolvedValue({ id: 'p1', status: 'paid' })
    const user = userEvent.setup()
    renderPage()
    expect(screen.getByText(/o estorno será solicitado no seu cartão.*conclusão depende da confirmação do provedor/)).toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: /Pagar R\$/ }))

    expect(await screen.findByText('tela de sucesso')).toBeInTheDocument()
    expect(fx.criar).toHaveBeenCalledWith(expect.objectContaining({ formaPagamento: 'cartao', servicoId: 's1', status: 'agendado', pago: false }), expect.anything())
    expect(fx.pagar).toHaveBeenCalledWith('a1', 'card1')
    expect(useBookingStore.getState().formaPagamento).toBe('cartao')
  })

  it('cartão recusado: mostra o motivo e continua na tela para tentar outro', async () => {
    fx.pagar.mockRejectedValue(new ApiError(422, 'Pagamento recusado: Transação não autorizada. Tente outro cartão.'))
    const user = userEvent.setup()
    renderPage()

    await user.click(screen.getByRole('button', { name: /Pagar R\$/ }))

    await waitFor(() => expect(fx.toastError).toHaveBeenCalledWith('Pagamento recusado: Transação não autorizada. Tente outro cartão.'))
    expect(screen.queryByText('tela de sucesso')).not.toBeInTheDocument()
    expect(screen.getByRole('button', { name: /Pagar R\$/ })).toBeEnabled()
  })

  it.each(['requested', 'pending', 'completed', 'failed', undefined])('estorno %s não é sucesso de reserva nem nova cobrança', async (refundStatus) => {
    fx.pagar.mockResolvedValue({ id: 'p1', status: refundStatus ? 'paid' : 'refunded', refundStatus })
    const user = userEvent.setup()
    renderPage()
    await user.click(screen.getByRole('button', { name: /Pagar R\$/ }))
    expect(await screen.findByText('extrato do cliente')).toBeInTheDocument()
    expect(screen.queryByText('tela de sucesso')).not.toBeInTheDocument()
    expect(fx.pagar).toHaveBeenCalledTimes(1)
    expect(fx.criar).toHaveBeenCalledTimes(1)
  })

  it('sem cartão salvo: pede o cartão e não deixa pagar antes de salvar', () => {
    fx.cartoes = []
    renderPage()

    expect(screen.getByLabelText('Número do cartão')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: /Pagar R\$/ })).toBeDisabled()
  })

  it('com sinal, cobra e mostra só o valor do sinal', () => {
    fx.metodos = { pix: true, cartao: true, valor: 15 }
    renderPage()

    expect(screen.getByRole('button', { name: /Pagar R\$\s*15,00/ })).toBeInTheDocument()
    expect(screen.getByText(/Sinal para garantir o horário/)).toBeInTheDocument()
  })

  it('ao adicionar outro cartão, mostra a pré-visualização enquanto digita e vira no CVV', async () => {
    const user = userEvent.setup()
    renderPage()

    expect(screen.queryByTestId('cartao-visual')).not.toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: /Usar outro cartão/ }))

    const preview = screen.getByTestId('cartao-visual')
    expect(preview).toHaveTextContent('•••• •••• •••• ••••')
    expect(preview).toHaveTextContent('SEU NOME')

    await user.type(screen.getByLabelText('Número do cartão'), '5162306219378829')
    await user.type(screen.getByLabelText('Nome impresso no cartão'), 'maria souza')
    await user.type(screen.getByLabelText('Validade'), '0831')
    expect(preview).toHaveTextContent('5162 3062 1937 8829')
    expect(preview).toHaveTextContent('MARIA SOUZA')
    expect(preview).toHaveTextContent('08/31')
    expect(screen.getByTestId('cartao-visual-bandeira')).toHaveTextContent('Mastercard')
    expect(preview).toHaveAttribute('data-lado', 'frente')

    await user.type(screen.getByLabelText('CVV'), '123')
    expect(preview).toHaveAttribute('data-lado', 'verso')
    expect(preview).toHaveTextContent('•••')
    expect(preview).not.toHaveTextContent('123')

    await user.click(screen.getByLabelText('Número do cartão'))
    expect(preview).toHaveAttribute('data-lado', 'frente')
  })
})
