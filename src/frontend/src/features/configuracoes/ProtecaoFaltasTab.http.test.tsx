import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { ProtecaoFaltasTab } from './ProtecaoFaltasTab'

vi.mock('sonner', () => ({ toast: { success: vi.fn(), error: vi.fn() } }))

describe('sinal pela tela e pelos hooks HTTP reais', () => {
  let client: QueryClient
  afterEach(() => { cleanup(); client?.clear(); vi.unstubAllGlobals() })

  it.each(['percentage', 'fixed'] as const)('salva e relê %s sem trocar o contrato da API', async (tipo) => {
    let pagamento = { requireDeposit: true, depositType: 'fixed', depositValue: '10.00', paymentExpirationMinutes: 10 }
    const enviados: unknown[] = []
    const fetchFake = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const path = String(input)
      if (path.endsWith('/api/configuracoes/protecao')) {
        return Response.json({ sinalObrigatorio: 'todos', faltasParaSinal: 1, faltasParaBloqueio: null, cancelamentoTardio: 'bloquear', cancellationLimitHours: 10, pagamentoOnlineAtivo: true })
      }
      if (path.endsWith('/api/configuracoes/pagamento')) {
        if (init?.method === 'PATCH') {
          const patch = JSON.parse(String(init.body))
          enviados.push(patch)
          if (!['fixed', 'percentage'].includes(patch.depositType)) return Response.json({ message: 'Tipo inválido' }, { status: 422 })
          pagamento = { ...pagamento, ...patch, depositValue: Number(patch.depositValue).toFixed(2) }
        }
        return Response.json(pagamento)
      }
      throw new Error(`Requisição inesperada: ${path}`)
    })
    vi.stubGlobal('fetch', fetchFake)
    client = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 }, mutations: { retry: false, gcTime: 0 } } })
    const montar = () => render(<QueryClientProvider client={client}><ProtecaoFaltasTab /></QueryClientProvider>)
    const view = montar()
    await screen.findByLabelText('Tipo do sinal')
    fireEvent.change(screen.getByLabelText('Tipo do sinal'), { target: { value: tipo } })
    fireEvent.change(screen.getByLabelText('Valor do sinal'), { target: { value: '25' } })
    fireEvent.click(screen.getByRole('button', { name: 'Salvar políticas' }))
    await waitFor(() => expect(enviados).toEqual([{ requireDeposit: true, depositType: tipo, depositValue: '25' }]))
    await waitFor(() => expect(screen.getByRole('button', { name: 'Salvar políticas' })).toBeDisabled())
    view.unmount()
    client.clear()
    montar()
    await waitFor(() => expect(screen.getByLabelText('Tipo do sinal')).toHaveValue(tipo))
    expect(screen.getByLabelText('Valor do sinal')).toHaveValue(25)
    expect(pagamento.paymentExpirationMinutes).toBe(10)
    expect(screen.getByText('Prazo atual: até 10h antes')).toBeInTheDocument()
    if (tipo === 'percentage') {
      expect(screen.getByText('25% do serviço')).toBeInTheDocument()
      fireEvent.change(screen.getByLabelText('Valor do sinal'), { target: { value: '101' } })
      expect(screen.getByRole('button', { name: 'Salvar políticas' })).toBeDisabled()
    }
    client.clear()
  })
})
