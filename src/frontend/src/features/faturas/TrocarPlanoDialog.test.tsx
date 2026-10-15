import { afterEach, describe, expect, it, vi } from 'vitest'
import { fireEvent, render, screen } from '@testing-library/react'
import { ApiError } from '@/lib/http'
import type { PlanOption, PlanOptions } from './api'
import { TrocarPlanoDialog } from './TrocarPlanoDialog'

const h = vi.hoisted(() => ({
  dados: null as unknown,
  trocar: vi.fn(),
  cancelar: vi.fn(),
  refetch: vi.fn(),
}))

vi.mock('./api', () => ({
  useBillingPlans: () => ({ data: h.dados, isLoading: false, error: null, refetch: h.refetch }),
  useChangePlan: () => ({ mutate: h.trocar, isPending: false }),
  useCancelScheduledPlan: () => ({ mutate: h.cancelar, isPending: false }),
}))

function plano(o: Partial<PlanOption>): PlanOption {
  return {
    id: 'x', nome: 'X', preco: '129.90', priceOnRequest: false, billingInterval: 'monthly',
    maxBarbers: 8, maxUsers: 15, maxClients: null, maxWhatsappMessages: 2000, features: [],
    current: false, schedules: false, blockers: [], losses: [], notices: [], effect: '', ...o,
  }
}

function opcoes(o: Partial<PlanOptions> = {}): PlanOptions {
  return {
    currentPlanId: 'pro',
    blocked: null,
    billingComplete: true,
    scheduled: null,
    plans: [
      plano({ id: 'start', nome: 'Start', preco: '0.00', maxBarbers: 2, maxUsers: 3, maxWhatsappMessages: 0,
        losses: ['online_payments', 'advanced_reports'], effect: 'Vale na hora: a cobrança recorrente é encerrada e as mensalidades em aberto são canceladas.',
        notices: ['O pagamento online (PIX e cartão) deixa de ser oferecido aos clientes.'] }),
      plano({ id: 'pro', nome: 'Pro', current: true, features: ['online_payments', 'advanced_reports'] }),
      plano({ id: 'premium', nome: 'Premium', preco: '299.90', maxBarbers: null, maxUsers: null, maxWhatsappMessages: null,
        features: ['online_payments', 'custom_whatsapp'], effect: 'Os recursos mudam na hora; o novo valor (R$ 299,90/mês) entra nas próximas mensalidades.' }),
    ],
    ...o,
  }
}

function abrir(onCompletarDados = vi.fn()) {
  render(<TrocarPlanoDialog open onOpenChange={vi.fn()} onCompletarDados={onCompletarDados} />)
}

describe('TrocarPlanoDialog — o servidor decide, a tela mostra antes de confirmar', () => {
  afterEach(() => {
    h.dados = null
    vi.clearAllMocks()
  })

  it('mostra o plano atual, preços e recursos; escolher outro mostra o efeito antes de trocar', () => {
    h.dados = opcoes()
    abrir()

    expect(screen.getByRole('radio', { name: /Pro.*plano atual/ })).toBeDisabled()
    expect(screen.getByText('Grátis')).toBeInTheDocument()
    expect(screen.getByText('Pagamentos online (PIX e cartão) · WhatsApp com número próprio')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Escolha um plano' })).toBeDisabled()

    fireEvent.click(screen.getByRole('radio', { name: /Premium/ }))
    expect(screen.getByText(/entra nas próximas mensalidades/)).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Trocar para Premium' }))

    expect(h.trocar).toHaveBeenCalledWith('premium', expect.objectContaining({ onSuccess: expect.any(Function) }))
  })

  it('rebaixar avisa o que se perde', () => {
    h.dados = opcoes()
    abrir()

    fireEvent.click(screen.getByRole('radio', { name: /Start/ }))
    expect(screen.getByText(/cobrança recorrente é encerrada/)).toBeInTheDocument()
    expect(screen.getByText('Pagamentos online (PIX e cartão), Relatórios avançados')).toBeInTheDocument()
    expect(screen.getByText(/deixa de ser oferecido aos clientes/)).toBeInTheDocument()
  })

  it('bloqueio do plano (uso acima do limite, dados de cobrança) trava a troca e oferece completar os dados', () => {
    const completar = vi.fn()
    h.dados = opcoes({
      plans: [
        plano({ id: 'start', nome: 'Start', preco: '0.00', blockers: [
          { code: 'over_limit', message: 'Você tem 3 profissionais ativos; o plano Start permite 2. Desative 1 antes de trocar.' },
        ] }),
        plano({ id: 'pro', nome: 'Pro', current: true }),
        plano({ id: 'premium', nome: 'Premium', blockers: [{ code: 'missing_billing_data', message: 'Complete os dados de cobrança antes de mudar para um plano pago.' }] }),
      ],
    })
    abrir(completar)

    fireEvent.click(screen.getByRole('radio', { name: /Start/ }))
    expect(screen.getByRole('alert')).toHaveTextContent('Desative 1 antes de trocar.')
    expect(screen.getByRole('button', { name: 'Trocar para Start' })).toBeDisabled()

    fireEvent.click(screen.getByRole('radio', { name: /Premium/ }))
    fireEvent.click(screen.getByRole('button', { name: 'Completar dados de cobrança' }))
    expect(completar).toHaveBeenCalled()
    expect(h.trocar).not.toHaveBeenCalled()
  })

  it('rebaixar com mês pago agenda a troca; com troca agendada, dá para cancelar', () => {
    h.dados = opcoes({
      plans: [
        plano({ id: 'start', nome: 'Start', preco: '0.00', schedules: true, effect: 'Você continua no plano Pro até 09/11/2026 (período já pago).' }),
        plano({ id: 'pro', nome: 'Pro', current: true }),
      ],
    })
    const { unmount } = render(<TrocarPlanoDialog open onOpenChange={vi.fn()} onCompletarDados={vi.fn()} />)
    fireEvent.click(screen.getByRole('radio', { name: /Start/ }))
    expect(screen.getByText(/continua no plano Pro até 09\/11\/2026/)).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Agendar troca para Start' }))
    expect(h.trocar).toHaveBeenCalledWith('start', expect.anything())
    unmount()

    h.dados = opcoes({ scheduled: { planId: 'start', nome: 'Start', effectiveAt: '2026-11-09T12:00:00-03:00' } })
    abrir()
    expect(screen.getByRole('status')).toHaveTextContent('Troca para o plano Start agendada para 09/11/2026.')
    fireEvent.click(screen.getByRole('button', { name: 'Cancelar troca agendada' }))
    expect(h.cancelar).toHaveBeenCalled()
  })

  it('mensalidade em atraso: explica e não deixa escolher', () => {
    h.dados = opcoes({ blocked: { reason: 'overdue', message: 'Pague a mensalidade em aberto para poder trocar de plano.' } })
    abrir()

    expect(screen.getByRole('alert')).toHaveTextContent('Pague a mensalidade em aberto')
    expect(screen.getByRole('radio', { name: /Premium/ })).toBeDisabled()
  })

  it('falha na troca aparece no diálogo e recarrega as opções', () => {
    h.dados = opcoes()
    h.trocar.mockImplementation((_id: string, opts?: { onError?: (e: unknown) => void }) =>
      opts?.onError?.(new ApiError(503, 'Não foi possível trocar o plano agora. Tente novamente em instantes.')),
    )
    abrir()

    fireEvent.click(screen.getByRole('radio', { name: /Premium/ }))
    fireEvent.click(screen.getByRole('button', { name: 'Trocar para Premium' }))

    expect(screen.getByRole('alert')).toHaveTextContent('Não foi possível trocar o plano agora.')
    expect(h.refetch).toHaveBeenCalled()
  })

  it('com valor combinado, o plano atual mostra o valor cobrado (não o de tabela)', () => {
    h.dados = opcoes({
      blocked: { reason: 'negotiated_price', message: 'Sua barbearia tem um valor combinado com a AW Code. Para trocar de plano, fale com a gente.' },
      plans: [plano({ id: 'pro', nome: 'Pro', preco: '199.90', current: true, chargedPrice: '149.90' })],
    })
    abrir()

    const atual = screen.getByRole('radio', { name: /Pro.*plano atual/ })
    expect(atual).toHaveTextContent(/149,90\/mês · valor combinado/)
    expect(atual).not.toHaveTextContent(/199,90/)
  })
})
