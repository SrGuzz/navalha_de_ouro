import { beforeEach, describe, expect, it, vi } from 'vitest'
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { useAuthStore } from '@/store/auth-store'
import { CheckoutPage } from './CheckoutPage'

const mocks = vi.hoisted(() => ({ mutate: vi.fn() }))

vi.mock('@/features/catalogo/api', () => ({
  usePlanos: () => ({
    data: [{
      id: 'plano-ouro',
      nome: 'Plano Ouro',
      precoMensal: 89.9,
      ciclo: 'mensal',
      servicosIncluidos: [{ servicoId: 's1', servicoNome: 'Corte', quantidade: 1 }],
      assinantesAtivos: 0,
    }],
  }),
}))

vi.mock('@/features/assinaturas/api', () => ({
  useCreateMembership: () => ({ mutate: mocks.mutate, isPending: false }),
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
    expect(screen.getByText('123')).toBeInTheDocument()

    await user.tab()
    expect(card).not.toHaveClass('is-flipped')
  })
})
