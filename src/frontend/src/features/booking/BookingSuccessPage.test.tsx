import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { render, screen } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import type { FormaPagamento } from '@/types/domain'
import { useBookingStore } from './store'
import { BookingSuccessPage } from './BookingSuccessPage'

vi.mock('@/features/catalogo/api', () => ({
  useServicos: () => ({ data: [{ id: 's1', nome: 'Corte', duracaoMin: 30, preco: 50, comissaoPct: 0, tipo: 'servico', ativo: true, cobrePorAssinatura: false }] }),
  useBarbeiros: () => ({ data: [{ id: 'b1', nome: 'Bruno' }] }),
}))

function renderSuccess(forma: FormaPagamento | undefined) {
  useBookingStore.setState({ servicoId: 's1', barbeiroId: 'b1', dia: '2026-07-07', horario: '09:00', formaPagamento: forma })
  return render(
    <MemoryRouter>
      <BookingSuccessPage />
    </MemoryRouter>,
  )
}

describe('BookingSuccessPage — não comunica pagamento inexistente', () => {
  beforeEach(() => useBookingStore.getState().reset())
  afterEach(() => vi.clearAllMocks())

  it('local (pagar na barbearia): mostra "Horário reservado!", nunca "Pagamento confirmado"', () => {
    renderSuccess('local')
    expect(screen.getByText('Horário reservado!')).toBeInTheDocument()
    expect(screen.queryByText(/Pagamento confirmado/i)).toBeNull()
    expect(screen.getByText('Na barbearia')).toBeInTheDocument()
  })

  it('plano: mostra "Agendamento confirmado!" e "Incluído no plano", sem "pago"', () => {
    renderSuccess('plano')
    expect(screen.getByText('Agendamento confirmado!')).toBeInTheDocument()
    expect(screen.getByText(/Incluído no plano/)).toBeInTheDocument()
    expect(screen.queryByText(/Pagamento confirmado/i)).toBeNull()
  })

  it('pix (confirmado pelo backend antes de chegar aqui): pode indicar pagamento', () => {
    renderSuccess('pix')
    expect(screen.getByText(/Pagamento confirmado/i)).toBeInTheDocument()
  })

  it('forma indefinida (navegação direta): nunca afirma pagamento', () => {
    renderSuccess(undefined)
    expect(screen.queryByText(/Pagamento confirmado/i)).toBeNull()
    expect(screen.getByText('Horário reservado!')).toBeInTheDocument()
  })
})
