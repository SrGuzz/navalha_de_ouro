import { beforeEach, describe, expect, it, vi } from 'vitest'
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { useAuthStore } from '@/store/auth-store'
import { CheckoutPage } from './CheckoutPage'

const mocks = vi.hoisted(() => ({
  mutate: vi.fn(),
  cards: [] as Array<Record<string, unknown>>,
  subscriptions: [] as Array<Record<string, unknown>>,
  vinculoDeRede: null as null | Record<string, unknown>,
}))

vi.mock('@/features/catalogo/api', () => ({
  usePlanos: () => ({
    data: [
      {
        id: 'plano-ouro',
        nome: 'Plano Ouro',
        precoMensal: 89.9,
        ciclo: 'mensal',
        servicosIncluidos: [{ servicoId: 's1', servicoNome: 'Corte', quantidade: 1 }],
        assinantesAtivos: 0,
      },
    ],
  }),
}))

vi.mock('@/features/assinaturas/api', () => ({
  useCreateMembership: () => ({ mutate: mocks.mutate, isPending: false }),
  useCustomerCards: () => ({ data: mocks.cards, isLoading: false }),
  useAssinantes: () => ({ data: mocks.subscriptions, isLoading: false }),
}))

vi.mock('@/features/rede/plano-rede-api', () => ({
  useVinculoDeRede: () => ({
    data: { vinculo: mocks.vinculoDeRede, podeVincular: false, motivo: null, impedePlanoLocal: !!mocks.vinculoDeRede },
    isSuccess: true,
    isFetching: false,
    isFetchedAfterMount: true,
  }),
}))

function renderPage() {
  return render(
    <MemoryRouter initialEntries={['/assinar/plano-ouro']}>
      <Routes>
        <Route path="/assinar/:planoId" element={<CheckoutPage />} />
      </Routes>
    </MemoryRouter>,
  )
}

describe('CheckoutPage', () => {
  beforeEach(() => {
    mocks.mutate.mockReset()
    mocks.cards = []
    mocks.subscriptions = []
    mocks.vinculoDeRede = null
    useAuthStore.setState({
      clienteToken: 'token',
      cliente: {
        id: 'cliente-1',
        nome: 'Cliente',
        telefone: '(31) 99999-9999',
        clienteDesde: '2026-01-01',
        visitas: 0,
        faltas: 0,
        fidelidadeSelos: 0,
        creditos: 0,
      },
    })
  })

  it('atualiza a prévia do cartão durante o preenchimento e vira no CVV', async () => {
    const user = userEvent.setup()
    renderPage()

    const numero = screen.getByLabelText('Número do cartão')
    await user.clear(numero)
    await user.type(numero, '4111111111111111')
    expect(numero).toHaveValue('4111 1111 1111 1111')
    expect(screen.getByText('4111 1111 1111 1111')).toBeInTheDocument()

    const card = screen.getByLabelText('Prévia do cartão').querySelector('.payment-card-tilt')
    const cvv = screen.getByLabelText('CVV')
    await user.click(cvv)
    await user.type(cvv, '123')
    expect(card).toHaveClass('is-flipped')
    // O verso mostra o CVV mascarado, nunca os dígitos.
    expect(screen.getByText('•••')).toBeInTheDocument()
    expect(screen.queryByText('123')).not.toBeInTheDocument()

    await user.tab()
    expect(card).not.toHaveClass('is-flipped')
  })

  it('oferece o cartão vinculado ao trocar de plano e não exige redigitação', async () => {
    const user = userEvent.setup()
    mocks.cards = [
      {
        id: 'card-1',
        brand: 'Visa',
        lastFour: '4242',
        expiryMonth: 12,
        expiryYear: 2030,
        holderName: 'CLIENTE',
        isDefault: true,
      },
    ]
    mocks.subscriptions = [
      {
        id: 'sub-1',
        clienteId: 'cliente-1',
        clienteNome: 'Cliente',
        planoId: 'plano-prata',
        planoNome: 'Plano Prata',
        status: 'ativo',
        usoCicloLabel: '',
        proximaCobranca: '21/10/2026',
        paymentMethod: { id: 'card-1', brand: 'Visa', lastFour: '4242' },
      },
    ]
    renderPage()

    expect(await screen.findByRole('radio', { name: /Visa.*4242/i })).toHaveAttribute('aria-checked', 'true')
    expect(screen.queryByLabelText('Número do cartão')).not.toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Confirmar troca para Plano Ouro' }))

    expect(mocks.mutate).toHaveBeenCalledWith(
      { planoId: 'plano-ouro', cardId: 'card-1' },
      expect.objectContaining({
        onSuccess: expect.any(Function),
      }),
    )
  })

  it('permite escolher um novo cartão mesmo quando já existe cartão salvo', async () => {
    const user = userEvent.setup()
    mocks.cards = [
      {
        id: 'card-1',
        brand: 'Mastercard',
        lastFour: '9876',
        expiryMonth: 8,
        expiryYear: 2031,
        holderName: 'CLIENTE',
        isDefault: true,
      },
    ]
    renderPage()

    await user.click(await screen.findByRole('radio', { name: 'Usar um novo cartão' }))
    expect(screen.getByLabelText('Número do cartão')).toBeInTheDocument()
    expect(screen.getByLabelText('Prévia do cartão')).toBeInTheDocument()
  })

  it('não oferece nova contratação quando a URL aponta para o plano atual', async () => {
    mocks.subscriptions = [
      {
        id: 'sub-1',
        clienteId: 'cliente-1',
        clienteNome: 'Cliente',
        planoId: 'plano-ouro',
        planoNome: 'Plano Ouro',
        status: 'ativo',
        usoCicloLabel: '',
        proximaCobranca: '21/10/2026',
      },
    ]
    renderPage()

    expect(await screen.findByText('Este já é o seu plano atual')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /Assinar por/i })).not.toBeInTheDocument()
  })

  it('com plano de outra unidade da rede vinculado, explica e não oferece assinar aqui', async () => {
    mocks.vinculoDeRede = {
      origemNome: 'Unidade Centro', planoNome: 'Clube Rede', status: 'ativo', motivo: null,
      fimDoCicloPago: '2026-10-31', servicos: [],
    }
    renderPage()

    expect(screen.getByText('Você já usa um plano da rede')).toBeInTheDocument()
    expect(screen.getByText(/O Clube Rede da unidade Unidade Centro está vinculado/)).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /Assinar por/ })).not.toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Ver meu plano da rede' })).toBeInTheDocument()
    expect(mocks.mutate).not.toHaveBeenCalled()
  })
})
