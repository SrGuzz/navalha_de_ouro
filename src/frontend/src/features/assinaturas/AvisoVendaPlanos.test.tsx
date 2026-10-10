import { afterEach, describe, expect, it, vi } from 'vitest'
import { fireEvent, render, screen } from '@testing-library/react'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { AvisoVendaPlanos } from './AvisoVendaPlanos'

const h = vi.hoisted(() => ({ salvarConta: vi.fn() }))
vi.mock('@/features/configuracoes/api', () => ({
  useUpdatePaymentAccount: () => ({ mutate: h.salvarConta, isPending: false }),
}))

function renderAviso(motivo: 'plan' | 'no_account' | 'no_card') {
  return render(
    <MemoryRouter initialEntries={['/admin/assinaturas']}>
      <Routes>
        <Route path="/admin/assinaturas" element={<AvisoVendaPlanos motivo={motivo} />} />
        <Route path="/admin/configuracoes" element={<div>CONFIGURACOES</div>} />
        <Route path="/admin/faturas" element={<div>FATURAS</div>} />
      </Routes>
    </MemoryRouter>,
  )
}

describe('AvisoVendaPlanos — por que os planos não aparecem para os clientes', () => {
  afterEach(() => vi.clearAllMocks())

  it('cartão desligado: explica e liga o cartão com um clique', () => {
    renderAviso('no_card')
    expect(screen.getByRole('alert')).toHaveTextContent('Seus planos não aparecem para os clientes')
    expect(screen.getByRole('alert')).toHaveTextContent('aceitando só PIX')
    fireEvent.click(screen.getByRole('button', { name: 'Aceitar cartão' }))
    expect(h.salvarConta).toHaveBeenCalledWith({ cartao: true }, expect.objectContaining({ onSuccess: expect.any(Function) }))
  })

  it('sem conta conectada leva às integrações', () => {
    renderAviso('no_account')
    fireEvent.click(screen.getByRole('button', { name: 'Conectar conta Asaas' }))
    expect(screen.getByText('CONFIGURACOES')).toBeInTheDocument()
  })

  it('plano da plataforma sem pagamento online leva à troca de plano', () => {
    renderAviso('plan')
    expect(screen.getByRole('alert')).toHaveTextContent('não inclui pagamento online')
    fireEvent.click(screen.getByRole('button', { name: 'Trocar de plano' }))
    expect(screen.getByText('FATURAS')).toBeInTheDocument()
  })
})
