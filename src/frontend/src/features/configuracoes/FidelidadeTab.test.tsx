import { beforeEach, describe, expect, it, vi } from 'vitest'
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router-dom'
import { FidelidadeTab } from './FidelidadeTab'

const h = vi.hoisted(() => ({ salvar: vi.fn(), dados: { ativa: true, meta: 10 } }))

vi.mock('./api', () => ({
  useFidelidadeSettings: () => ({ data: h.dados, isLoading: false, isError: false, error: null, refetch: vi.fn() }),
  useUpdateFidelidadeSettings: () => ({ mutate: h.salvar, isPending: false }),
}))

function renderTab() {
  return render(
    <MemoryRouter>
      <FidelidadeTab />
    </MemoryRouter>,
  )
}

beforeEach(() => {
  h.salvar.mockReset()
  h.dados = { ativa: true, meta: 10 }
})

describe('FidelidadeTab', () => {
  it('desliga o cartão fidelidade', async () => {
    const user = userEvent.setup()
    renderTab()

    const interruptor = screen.getByRole('switch', { name: 'Oferecer cartão fidelidade' })
    expect(interruptor).toBeChecked()
    await user.click(interruptor)
    await user.click(screen.getByRole('button', { name: 'Salvar fidelidade' }))

    expect(h.salvar).toHaveBeenCalledWith({ ativa: false, meta: 10 }, expect.anything())
  })

  it('escolhe quantos selos completam o cartão', async () => {
    const user = userEvent.setup()
    renderTab()

    await user.click(screen.getByRole('button', { name: '5 selos' }))
    await user.click(screen.getByRole('button', { name: 'Salvar fidelidade' }))

    expect(h.salvar).toHaveBeenCalledWith({ ativa: true, meta: 5 }, expect.anything())
  })

  it('não salva uma meta fora de 3 a 30 selos', async () => {
    const user = userEvent.setup()
    renderTab()

    const campo = screen.getByRole('spinbutton', { name: 'Quantidade de selos' })
    await user.clear(campo)
    await user.type(campo, '2')

    expect(screen.getByText('Use de 3 a 30 selos.')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Salvar fidelidade' })).toBeDisabled()
  })

  it('aponta onde escolher os serviços que contam selo', () => {
    renderTab()
    expect(screen.getByRole('link', { name: 'Serviços' })).toHaveAttribute('href', '/admin/servicos')
  })
})
