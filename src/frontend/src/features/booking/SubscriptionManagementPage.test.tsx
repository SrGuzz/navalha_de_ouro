import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router-dom'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { useAuthStore } from '@/store/auth-store'
import { SubscriptionManagementPage } from './SubscriptionManagementPage'

function json(body: unknown) {
  return new Response(JSON.stringify(body), { headers: { 'Content-Type': 'application/json' } })
}

function renderPage() {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  return render(
    <QueryClientProvider client={queryClient}>
      <MemoryRouter initialEntries={['/conta/assinaturas']}>
        <SubscriptionManagementPage />
      </MemoryRouter>
    </QueryClientProvider>,
  )
}

describe('SubscriptionManagementPage', () => {
  beforeEach(() => {
    useAuthStore.setState({ clienteToken: 'token-cliente', cliente: { id: 'cliente-1', nome: 'Cliente Teste' } as never })
    vi.stubGlobal('fetch', vi.fn(async (input: string) => {
      const url = String(input)
      if (url.includes('/api/assinantes')) return json([{
        id: 'sub-1', clienteId: 'cliente-1', clienteNome: 'Cliente Teste', planoId: 'plano-1',
        planoNome: 'Clube Ouro', status: 'ativo', usoCicloLabel: '0/1 serviços',
        contractedPrice: 89.9, billingCycle: 'mensal',
        proximaCobranca: '2026-10-06', nextDueDate: '2026-10-06',
        paymentMethod: { id: 'card-1', brand: 'Visa', lastFour: '4444' },
      }])
      if (url.includes('/api/rede/vinculo')) return json({ vinculo: null, podeVincular: false, motivo: null, impedePlanoLocal: false })
      if (url.includes('/api/assinatura/rede')) return json({ disponivel: false, unidades: [] })
      if (url.includes('/api/cartoes')) return json([{
        id: 'card-1', brand: 'Visa', lastFour: '4444', expiryMonth: 12,
        expiryYear: 2030, holderName: 'CLIENTE TESTE', isDefault: true,
      }])
      return json([])
    }))
  })

  afterEach(() => vi.unstubAllGlobals())

  it('exibe assinatura recorrente e somente os dados mascarados do cartão', async () => {
    renderPage()

    expect(await screen.findByText('Clube Ouro')).toBeInTheDocument()
    expect(screen.getByText(/R\$\s*89,90 \/ mensal/)).toBeInTheDocument()
    expect(screen.getAllByText(/Visa.*4444/)).toHaveLength(2)
    expect(screen.getByText('Cancelar assinatura')).toBeInTheDocument()
    expect(screen.getByText('EM USO')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: /Adicionar/ })).toBeInTheDocument()
  })

  it('ao adicionar cartão, mostra a prévia enquanto digita e vira no CVV', async () => {
    const user = userEvent.setup()
    renderPage()

    await screen.findByText('Clube Ouro')
    expect(screen.queryByLabelText('Prévia do cartão')).not.toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: /Adicionar/ }))

    const preview = screen.getByLabelText('Prévia do cartão')
    await user.type(screen.getByLabelText('Número do cartão'), '4111111111111111')
    expect(preview).toHaveTextContent('4111 1111 1111 1111')
    expect(screen.getByTestId('cartao-visual-bandeira')).toHaveTextContent('Visa')

    await user.type(screen.getByLabelText('CVV'), '987')
    expect(preview).toHaveAttribute('data-lado', 'verso')
    expect(preview).not.toHaveTextContent('987')
  })
})
