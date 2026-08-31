import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import type { Agendamento } from '@/types/domain'
import { useAuthStore } from '@/store/auth-store'
import { useBookingStore } from './store'
import { PixPage } from './PixPage'

const h = vi.hoisted(() => ({
  servico: { id: 's1', nome: 'Corte', duracaoMin: 30, preco: 50, comissaoPct: 0, tipo: 'servico', ativo: true, cobrePorAssinatura: false },
  poll: { current: [] as unknown[] },
  lastOpts: undefined as { refetchInterval?: number | false } | undefined,
  updateMutate: vi.fn(),
}))

vi.mock('@/features/catalogo/api', () => ({ useServicos: () => ({ data: [h.servico] }) }))
vi.mock('@/features/agenda/api', () => ({
  useAgendamentosDoCliente: (_id: unknown, opts: { refetchInterval?: number | false }) => {
    h.lastOpts = opts
    return { data: h.poll.current }
  },
  // Continua exportado para não quebrar caso algo ainda importe (não deve ser usado).
  useUpdateAgendamento: () => ({ mutate: h.updateMutate }),
}))

function appt(over: Partial<Agendamento>): Agendamento {
  return {
    id: 'a1', clienteId: 'c1', clienteNome: 'Cliente', servicoId: 's1', servicoNome: 'Corte',
    barbeiroId: 'b1', data: '2026-07-07', inicioMin: 540, duracaoMin: 30, status: 'agendado',
    pago: false, assinante: false, formaPagamento: 'pix', ...over,
  }
}

function renderPix() {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  return render(
    <QueryClientProvider client={qc}>
      <MemoryRouter initialEntries={['/agendar/pix']}>
        <Routes>
          <Route path="/agendar/pix" element={<PixPage />} />
          <Route path="/agendar/sucesso" element={<div>SUCESSO</div>} />
          <Route path="/agendar" element={<div>WIZARD</div>} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  )
}

describe('PixPage — status vem do backend, front nunca marca pago', () => {
  beforeEach(() => {
    h.poll.current = []
    h.updateMutate.mockReset()
    useBookingStore.setState({ servicoId: 's1', dia: '2026-07-07', horario: '09:00', agendamentoCriadoId: 'a1', formaPagamento: 'pix' })
    useAuthStore.setState({ clienteToken: 't', cliente: { id: 'c1', nome: 'Cliente', telefone: '(11) 90000-0000', email: 'c@x.com', clienteDesde: '2023-01-01', visitas: 0, faltas: 0, fidelidadeSelos: 0, creditos: 0 } })
  })
  afterEach(() => {
    vi.unstubAllEnvs()
    vi.clearAllMocks()
  })

  it('em PRODUÇÃO não expõe botão de simular pagamento', () => {
    vi.stubEnv('VITE_API_URL', 'https://api.exemplo')
    renderPix()
    expect(screen.queryByText(/simular pagamento/i)).toBeNull()
  })

  it('em DEMO o "simular" apenas navega — nunca faz PATCH marcando pago', async () => {
    vi.stubEnv('VITE_API_URL', '')
    const user = userEvent.setup()
    renderPix()
    const botao = screen.getByText(/simular pagamento/i)
    await user.click(botao)
    expect(await screen.findByText('SUCESSO')).toBeInTheDocument()
    // Jamais uma mutação marcando pago/confirmado a partir do front.
    expect(h.updateMutate).not.toHaveBeenCalled()
  })

  it('em PRODUÇÃO, avança para sucesso SOMENTE quando o backend confirma o pagamento', async () => {
    vi.stubEnv('VITE_API_URL', 'https://api.exemplo')
    h.poll.current = [appt({ id: 'a1', pago: true, status: 'confirmado' })]
    renderPix()
    expect(await screen.findByText('SUCESSO')).toBeInTheDocument()
    expect(h.updateMutate).not.toHaveBeenCalled()
  })

  it('pending: continua aguardando (não navega, não marca pago)', () => {
    vi.stubEnv('VITE_API_URL', 'https://api.exemplo')
    h.poll.current = [appt({ id: 'a1', pago: false, status: 'agendado' })]
    renderPix()
    expect(screen.getByText('Aguardando confirmação do pagamento')).toBeInTheDocument()
    expect(screen.queryByText('SUCESSO')).toBeNull()
    expect(h.updateMutate).not.toHaveBeenCalled()
  })

  it('polling é de leitura e não-agressivo em produção; desligado em demo', () => {
    vi.stubEnv('VITE_API_URL', 'https://api.exemplo')
    h.poll.current = [appt({ id: 'a1' })]
    const { unmount } = renderPix()
    // Intervalo limitado (não é loop agressivo); React Query encerra no unmount.
    expect(h.lastOpts?.refetchInterval).toBe(8000)
    unmount()

    vi.stubEnv('VITE_API_URL', '') // demo
    renderPix()
    expect(h.lastOpts?.refetchInterval).toBe(false)
  })
})
