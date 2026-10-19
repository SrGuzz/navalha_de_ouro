import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { ApiError } from '@/lib/http'
import { useBookingStore } from './store'
import type { PixPayment } from './payment-api'
import { PixPage } from './PixPage'

const h = vi.hoisted(() => ({
  servico: { id: 's1', nome: 'Corte', duracaoMin: 30, preco: 50, comissaoPct: 0, tipo: 'servico', ativo: true, cobrePorAssinatura: false },
  createMutate: vi.fn(),
  status: { current: undefined as unknown },
}))

vi.mock('@/features/catalogo/api', () => ({ useServicos: () => ({ data: [h.servico] }) }))
vi.mock('./payment-api', () => ({
  useCreatePixPayment: () => ({ mutate: h.createMutate, isPending: false }),
  usePixPaymentStatus: () => ({ data: h.status.current }),
}))

function pay(over: Partial<PixPayment> = {}): PixPayment {
  return {
    id: 'p1', agendamentoId: 'a1', status: 'pending', method: 'pix', amount: '75.00',
    pixPayload: '00020126-copia-e-cola-real', pixQrCode: 'QRBASE64', expiresAt: null, paidAt: null, ...over,
  }
}

function renderPix() {
  return render(
    <MemoryRouter initialEntries={['/agendar/pix']}>
      <Routes>
        <Route path="/agendar/pix" element={<PixPage />} />
        <Route path="/agendar/sucesso" element={<div>SUCESSO</div>} />
        <Route path="/agendar" element={<div>WIZARD</div>} />
        <Route path="/conta/extrato" element={<div>EXTRATO</div>} />
      </Routes>
    </MemoryRouter>,
  )
}

describe('PixPage — QR real do backend, sem escrita de pagamento', () => {
  beforeEach(() => {
    h.createMutate.mockReset()
    h.status.current = undefined
    useBookingStore.setState({ servicoId: 's1', dia: '2026-07-07', horario: '09:00', agendamentoCriadoId: 'a1', formaPagamento: 'pix' })
  })
  afterEach(() => {
    vi.unstubAllEnvs()
    vi.clearAllMocks()
  })

  it('produção: cria a cobrança e renderiza o QR + copia-e-cola do backend', async () => {
    vi.stubEnv('VITE_API_URL', 'https://api.exemplo')
    h.createMutate.mockImplementation((_id: string, opts: { onSuccess?: (p: PixPayment) => void }) => opts?.onSuccess?.(pay()))
    renderPix()

    expect(h.createMutate).toHaveBeenCalledWith('a1', expect.anything())
    const img = await screen.findByAltText('QR Code do PIX')
    expect(img.getAttribute('src')).toContain('data:image/png;base64,QRBASE64')
    expect(screen.getByText('00020126-copia-e-cola-real')).toBeInTheDocument()
    expect(screen.getByText(/o estorno será solicitado via PIX.*conclusão depende da confirmação do provedor/)).toBeInTheDocument()
  })

  it('produção: pending continua aguardando; não navega', async () => {
    vi.stubEnv('VITE_API_URL', 'https://api.exemplo')
    h.createMutate.mockImplementation((_id: string, opts: { onSuccess?: (p: PixPayment) => void }) => opts?.onSuccess?.(pay({ status: 'pending' })))
    renderPix()
    await screen.findByAltText('QR Code do PIX')
    expect(screen.queryByText('SUCESSO')).toBeNull()
  })

  it('produção: avança ao sucesso somente quando o backend confirma (paid)', async () => {
    vi.stubEnv('VITE_API_URL', 'https://api.exemplo')
    h.createMutate.mockImplementation((_id: string, opts: { onSuccess?: (p: PixPayment) => void }) => opts?.onSuccess?.(pay({ status: 'pending' })))
    h.status.current = pay({ status: 'paid' })
    renderPix()
    expect(await screen.findByText('SUCESSO')).toBeInTheDocument()
  })

  it('produção: erro ao gerar a cobrança mostra estado de erro (sem spinner infinito)', async () => {
    vi.stubEnv('VITE_API_URL', 'https://api.exemplo')
    h.createMutate.mockImplementation((_id: string, opts: { onError?: (e: unknown) => void }) =>
      opts?.onError?.(new ApiError(503, 'Recebimento não configurado para esta barbearia.')),
    )
    renderPix()
    expect(await screen.findByText('Não foi possível gerar a cobrança PIX')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Voltar e escolher um horário' })).toBeInTheDocument()
    expect(screen.queryByText('Gerando cobrança PIX…')).toBeNull()
    expect(screen.queryByAltText('QR Code do PIX')).toBeNull()
  })

  it.each([
    ['requested', 'Estorno solicitado'],
    ['pending', 'Aguardando confirmação do estorno'],
    ['completed', 'Estorno concluído'],
    ['failed', 'Estorno falhou'],
    [undefined, 'Estorno em verificação'],
  ] as const)('pagamento com estorno %s não confirma reserva nem oferece pagar novamente', async (refundStatus, label) => {
    vi.stubEnv('VITE_API_URL', 'https://api.exemplo')
    const payment = pay({ status: refundStatus ? 'paid' : 'refunded', ...{ refundStatus } })
    h.createMutate.mockImplementation((_id: string, opts: { onSuccess: (p: PixPayment) => void }) => opts.onSuccess(payment))
    const user = userEvent.setup()
    renderPix()
    expect(await screen.findByText(label)).toBeInTheDocument()
    expect(screen.queryByText('SUCESSO')).not.toBeInTheDocument()
    expect(screen.queryByAltText('QR Code do PIX')).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Copiar' })).not.toBeInTheDocument()
    expect(screen.queryByText(/reservado até o fim do tempo/)).not.toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Acompanhar no extrato' }))
    expect(await screen.findByText('EXTRATO')).toBeInTheDocument()
    expect(h.createMutate).toHaveBeenCalledTimes(1)
  })

  it('needsVerification prevalece sobre completed e paid enquanto o provedor é verificado', async () => {
    vi.stubEnv('VITE_API_URL', 'https://api.exemplo')
    h.status.current = pay({status: 'paid', refundStatus: 'completed', refundNeedsVerification: true})
    renderPix()
    expect(await screen.findByText('Estorno em verificação')).toBeInTheDocument()
    expect(screen.queryByText('SUCESSO')).not.toBeInTheDocument()
    expect(screen.queryByAltText('QR Code do PIX')).not.toBeInTheDocument()
  })

  it('produção: cobrança expirada mostra estado de expiração', async () => {
    vi.stubEnv('VITE_API_URL', 'https://api.exemplo')
    h.createMutate.mockImplementation((_id: string, opts: { onSuccess?: (p: PixPayment) => void }) => opts?.onSuccess?.(pay({ status: 'expired' })))
    renderPix()
    expect(await screen.findByText('A cobrança PIX expirou')).toBeInTheDocument()
  })

  it('cobrança expirada: o horário foi liberado e o cliente escolhe outro (sem gerar PIX para horário cancelado)', async () => {
    vi.stubEnv('VITE_API_URL', 'https://api.exemplo')
    h.createMutate.mockImplementation((_id: string, opts: { onSuccess?: (p: PixPayment) => void }) => opts?.onSuccess?.(pay({ status: 'expired' })))
    const user = userEvent.setup()
    renderPix()

    expect(await screen.findByText(/horário foi\s+liberado/)).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Gerar nova cobrança' })).toBeNull()
    await user.click(screen.getByRole('button', { name: 'Escolher o horário de novo' }))

    expect(await screen.findByText('WIZARD')).toBeInTheDocument()
    expect(useBookingStore.getState()).toMatchObject({ step: 3, horario: undefined, agendamentoCriadoId: undefined, servicoId: 's1', dia: '2026-07-07' })
    expect(h.createMutate).toHaveBeenCalledTimes(1)
  })

  it('prazo zerado e ainda pendente: avisa que está liberando o horário', async () => {
    vi.stubEnv('VITE_API_URL', 'https://api.exemplo')
    const passou = new Date(Date.now() - 1000).toISOString()
    h.createMutate.mockImplementation((_id: string, opts: { onSuccess?: (p: PixPayment) => void }) => opts?.onSuccess?.(pay({ expiresAt: passou })))
    renderPix()

    expect(await screen.findByText('O tempo para pagar terminou. Liberando o horário…')).toBeInTheDocument()
    expect(screen.getByText('0:00')).toBeInTheDocument()
  })

  it('produção sem agendamento (link direto/reload): não fica em spinner infinito', () => {
    vi.stubEnv('VITE_API_URL', 'https://api.exemplo')
    useBookingStore.setState({ agendamentoCriadoId: undefined })
    renderPix()
    expect(screen.getByText('Nenhuma cobrança em andamento')).toBeInTheDocument()
    expect(h.createMutate).not.toHaveBeenCalled()
    expect(screen.queryByText('Gerando cobrança PIX…')).toBeNull()
  })

  it('demo: usa QR de exemplo, não cria cobrança, e "simular" só navega', async () => {
    vi.stubEnv('VITE_API_URL', '')
    const user = userEvent.setup()
    renderPix()

    expect(h.createMutate).not.toHaveBeenCalled()
    expect(screen.getByText(/QR PIX · demo/)).toBeInTheDocument()
    await user.click(screen.getByText(/simular pagamento/i))
    expect(await screen.findByText('SUCESSO')).toBeInTheDocument()
  })
  it('recarregar a página: retoma a cobrança pelo agendamento da URL', async () => {
    vi.stubEnv('VITE_API_URL', 'https://api.exemplo')
    useBookingStore.getState().reset() // estado em memória perdido
    h.createMutate.mockImplementation((_id: string, opts: { onSuccess?: (p: PixPayment) => void }) =>
      opts?.onSuccess?.(pay({ agendamentoId: 'a9', expiresAt: new Date(Date.now() + 10 * 60_000).toISOString() })),
    )
    render(
      <MemoryRouter initialEntries={['/agendar/pix?agendamento=a9']}>
        <Routes>
          <Route path="/agendar/pix" element={<PixPage />} />
        </Routes>
      </MemoryRouter>,
    )

    expect(h.createMutate).toHaveBeenCalledWith('a9', expect.anything())
    await screen.findByAltText('QR Code do PIX')
    expect(screen.queryByText('Nenhuma cobrança em andamento')).toBeNull()
    // O tempo conta até a validade real da cobrança (~10 min), não 15 fixos.
    expect(screen.getByText(/^(9|10):\d{2}$/)).toBeInTheDocument()
  })
})
