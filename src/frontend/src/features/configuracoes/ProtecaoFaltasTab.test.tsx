import { afterEach, describe, expect, it, vi } from 'vitest'
import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { ProtecaoFaltasTab } from './ProtecaoFaltasTab'

const h = vi.hoisted(() => ({
  protecao: null as unknown,
  pagamento: null as unknown,
  salvarProtecao: vi.fn(),
  salvarPagamento: vi.fn(),
}))

vi.mock('./api', () => ({
  useProtecaoFaltas: () => ({ data: h.protecao, isError: false }),
  usePaymentSettings: () => ({ data: h.pagamento }),
  useUpdateProtecaoFaltas: () => ({ mutateAsync: h.salvarProtecao, isPending: false }),
  useUpdatePaymentSettings: () => ({ mutateAsync: h.salvarPagamento, isPending: false }),
}))
vi.mock('sonner', () => ({ toast: { success: vi.fn(), error: vi.fn() } }))

function protecao(over: Record<string, unknown> = {}) {
  return {
    sinalObrigatorio: 'nao', faltasParaSinal: 1, faltasParaBloqueio: null, cancelamentoTardio: 'bloquear',
    cancellationLimitHours: 2, pagamentoOnlineAtivo: true, ...over,
  }
}

describe('ProtecaoFaltasTab', () => {
  afterEach(() => vi.clearAllMocks())

  it('sem pagamento online, só permite "não exigir" e explica onde ligar', () => {
    h.protecao = protecao({ pagamentoOnlineAtivo: false })
    h.pagamento = { requireDeposit: false, depositType: null, depositValue: '0' }
    render(<ProtecaoFaltasTab />)

    expect(screen.getByRole('status')).toHaveTextContent(/Integrações/)
    expect(screen.getByRole('radio', { name: /de todos/i })).toBeDisabled()
    expect(screen.getByRole('radio', { name: /só de quem já faltou/i })).toBeDisabled()
  })

  it('salva sinal para quem faltou, valor do sinal, cancelamento tardio e bloqueio', async () => {
    h.protecao = protecao()
    h.pagamento = { requireDeposit: false, depositType: null, depositValue: '0' }
    h.salvarProtecao.mockResolvedValue({})
    h.salvarPagamento.mockResolvedValue({})
    render(<ProtecaoFaltasTab />)
    expect(screen.getByRole('button', { name: 'Salvar políticas' })).toBeDisabled()

    fireEvent.click(screen.getByRole('radio', { name: /só de quem já faltou/i }))
    fireEvent.change(screen.getByLabelText('Faltas para exigir sinal'), { target: { value: '2' } })
    fireEvent.click(screen.getByRole('switch', { name: /cobrar só uma parte/i }))
    fireEvent.change(screen.getByLabelText('Tipo do sinal'), { target: { value: 'percentage' } })
    fireEvent.change(screen.getByLabelText('Valor do sinal'), { target: { value: '30' } })
    fireEvent.click(screen.getByRole('radio', { name: /permitir e reter o sinal/i }))
    fireEvent.click(screen.getByRole('switch', { name: /bloquear automaticamente/i }))
    fireEvent.click(screen.getByRole('button', { name: 'Salvar políticas' }))

    await waitFor(() => expect(h.salvarProtecao).toHaveBeenCalled())
    expect(h.salvarPagamento).toHaveBeenCalledWith({ requireDeposit: true, depositType: 'percentage', depositValue: '30' })
    expect(h.salvarProtecao).toHaveBeenCalledWith(
      expect.objectContaining({ sinalObrigatorio: 'faltosos', faltasParaSinal: 2, cancelamentoTardio: 'reter_sinal', faltasParaBloqueio: 3 }),
    )
  })
})
