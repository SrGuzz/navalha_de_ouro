import { afterEach, describe, expect, it, vi } from 'vitest'
import { fireEvent, render, screen } from '@testing-library/react'
import { IntegracoesTab } from './IntegracoesTab'

const h = vi.hoisted(() => ({
  wa: null as unknown,
  pay: null as unknown,
  saveWa: vi.fn(),
  savePay: vi.fn(),
}))

vi.mock('./api', () => ({
  useWhatsAppSettings: () => ({ data: h.wa }),
  useUpdateWhatsAppSettings: () => ({ mutate: h.saveWa, isPending: false }),
  usePaymentSettings: () => ({ data: h.pay }),
  useUpdatePaymentSettings: () => ({ mutate: h.savePay, isPending: false }),
}))

function wa(over: Record<string, unknown> = {}) {
  return { mode: 'platform', configured: true, canUseCustom: true, account: null, usage: { used: 12, limit: 100 }, recentErrors: 0, ...over }
}
function pay(over: Record<string, unknown> = {}) {
  return {
    onlinePaymentEnabled: false, requireDeposit: false, depositType: null, depositValue: '0',
    membershipPlanChangePolicy: 'preserve_existing',
    autoConfirmAfterPayment: false, paymentExpirationMinutes: 15, hasActiveAccount: true, ...over,
  }
}

describe('IntegracoesTab — reflete plano/conta e nunca expõe segredos', () => {
  afterEach(() => {
    h.wa = null
    h.pay = null
    vi.clearAllMocks()
  })

  it('mostra estado e uso, sem qualquer segredo (token/app_secret/credenciais)', () => {
    h.wa = wa()
    h.pay = pay({ hasActiveAccount: true })
    render(<IntegracoesTab />)

    // Central da plataforma configurada = ATIVO (antes aparecia cinza, como se desligado).
    expect(screen.getByText('ATIVO · CENTRAL DA PLATAFORMA')).toBeInTheDocument()
    expect(screen.getByText(/Enviadas este mês: 12 \/ 100/)).toBeInTheDocument()
    expect(screen.getByText('CONTA CONECTADA')).toBeInTheDocument()

    // Nenhum segredo é renderizado (o backend nem os envia).
    expect(screen.queryByText(/access_token|app_secret|token|secret|credenc/i)).toBeNull()
  })

  it('sem credenciais de envio, o selo avisa que não está configurado', () => {
    h.wa = wa({ configured: false })
    h.pay = pay()
    render(<IntegracoesTab />)

    expect(screen.getByText('NÃO CONFIGURADO · CENTRAL DA PLATAFORMA')).toBeInTheDocument()
  })

  it('limite de WhatsApp do plano atingido: avisa que as mensagens pararam', () => {
    h.wa = wa({ usage: { used: 100, limit: 100 } })
    h.pay = pay()
    render(<IntegracoesTab />)

    expect(screen.getByText(/Limite de mensagens do plano atingido/)).toBeInTheDocument()
  })

  it('número próprio: não mostra limite nem aviso (o limite é da conta central)', () => {
    h.wa = wa({ mode: 'tenant', usage: { used: 150, limit: 100 } })
    h.pay = pay()
    render(<IntegracoesTab />)

    expect(screen.getByText(/Enviadas este mês: 150$/)).toBeInTheDocument()
    expect(screen.queryByText(/Limite de mensagens do plano atingido/)).toBeNull()
  })

  it('plano sem pagamento online: interruptor desligado e travado, com aviso', () => {
    h.wa = wa()
    h.pay = pay({ hasActiveAccount: true, onlinePaymentEnabled: true, onlinePaymentAllowedByPlan: false })
    render(<IntegracoesTab />)

    const toggle = screen.getByRole('switch', { name: 'Habilitar pagamento online' })
    expect(toggle).toBeDisabled()
    expect(toggle).not.toBeChecked()
    expect(screen.getByText(/não estão incluídos no plano da sua barbearia/)).toBeInTheDocument()
  })

  it('plano com pagamento online e conta ativa: interruptor liberado', () => {
    h.wa = wa()
    h.pay = pay({ hasActiveAccount: true, onlinePaymentAllowedByPlan: true })
    render(<IntegracoesTab />)

    expect(screen.getByRole('switch', { name: 'Habilitar pagamento online' })).toBeEnabled()
    expect(screen.queryByText(/não estão incluídos no plano/)).toBeNull()
  })

  it('sem a feature de número próprio, o toggle fica desabilitado (requer upgrade)', () => {
    h.wa = wa({ canUseCustom: false })
    h.pay = pay()
    render(<IntegracoesTab />)

    expect(screen.getByText(/requer upgrade/)).toBeInTheDocument()
    expect(screen.getByRole('switch', { name: 'Usar WhatsApp próprio' })).toBeDisabled()
  })

  it('sem conta de recebimento, o pagamento online fica desabilitado com aviso', () => {
    h.wa = wa()
    h.pay = pay({ hasActiveAccount: false })
    render(<IntegracoesTab />)

    expect(screen.getByText('SEM CONTA')).toBeInTheDocument()
    expect(screen.getByText(/Conecte uma conta de recebimento/)).toBeInTheDocument()
    expect(screen.getByRole('switch', { name: 'Habilitar pagamento online' })).toBeDisabled()
  })

  it('permite escolher se a edição do plano atualiza assinaturas existentes', () => {
    h.wa = wa()
    h.pay = pay()
    render(<IntegracoesTab />)

    fireEvent.click(screen.getByRole('button', { name: /Atualizar assinantes atuais/ }))

    expect(h.savePay).toHaveBeenCalledWith(
      { membershipPlanChangePolicy: 'update_existing' },
      expect.objectContaining({ onSuccess: expect.any(Function), onError: expect.any(Function) }),
    )
  })
})
