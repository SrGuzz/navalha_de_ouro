import { afterEach, describe, expect, it, vi } from 'vitest'
import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { ApiError } from '@/lib/http'
import { IntegracoesTab } from './IntegracoesTab'

const h = vi.hoisted(() => ({
  wa: null as unknown,
  pay: null as unknown,
  saveWa: vi.fn(),
  savePay: vi.fn(),
  saveConta: vi.fn(),
  conectar: vi.fn(),
}))

vi.mock('sonner', () => ({ toast: { success: vi.fn(), error: vi.fn() } }))
vi.mock('./api', () => ({
  useWhatsAppSettings: () => ({ data: h.wa }),
  useUpdateWhatsAppSettings: () => ({ mutateAsync: h.saveWa, isPending: false }),
  usePaymentSettings: () => ({ data: h.pay }),
  useUpdatePaymentSettings: () => ({ mutateAsync: h.savePay, isPending: false }),
  useUpdatePaymentAccount: () => ({ mutateAsync: h.saveConta, isPending: false }),
  useConnectPaymentAccount: () => ({ mutate: h.conectar, isPending: false }),
}))

const contaConectada = {
  provider: 'asaas', name: 'Barbearia do Zé', email: 'ze@exemplo.com', environment: 'sandbox',
  pix: true, cartao: false, webhook: true, connectedAt: '2026-10-09T10:00:00-03:00',
}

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

  it('sem número conectado pela AW Code, a opção de número próprio não aparece', () => {
    h.wa = wa({ canUseCustom: true, account: null })
    h.pay = pay()
    render(<IntegracoesTab />)

    expect(screen.queryByRole('switch', { name: 'Usar WhatsApp próprio' })).toBeNull()
    expect(screen.getByText(/número central da AW Code/)).toBeInTheDocument()
  })

  it('com número já ligado mas sem a feature, o toggle fica desabilitado (requer upgrade)', () => {
    h.wa = wa({ canUseCustom: false, account: { status: 'active', phoneNumber: '+5511999990000', displayName: 'Zé' } })
    h.pay = pay()
    render(<IntegracoesTab />)

    expect(screen.getByText(/requer upgrade/)).toBeInTheDocument()
    expect(screen.getByRole('switch', { name: 'Usar WhatsApp próprio' })).toBeDisabled()
  })

  it('sem conta de recebimento, o pagamento online fica desabilitado e o dono pode conectar', () => {
    h.wa = wa()
    h.pay = pay({ hasActiveAccount: false, onlinePaymentAllowedByPlan: true, account: null })
    render(<IntegracoesTab />)

    expect(screen.getByText('SEM CONTA')).toBeInTheDocument()
    expect(screen.getByText(/Conecte sua conta Asaas para receber/)).toBeInTheDocument()
    expect(screen.getByRole('switch', { name: 'Habilitar pagamento online' })).toBeDisabled()
    expect(screen.getByRole('button', { name: 'Conectar conta Asaas' })).toBeInTheDocument()
  })

  it('conectar: cola a chave, envia sem espaços e mostra o motivo da recusa no campo', () => {
    h.wa = wa()
    h.pay = pay({ hasActiveAccount: false, onlinePaymentAllowedByPlan: true, account: null, asaasEnvironment: 'sandbox' })
    h.conectar.mockImplementation((_chave: string, opts?: { onError?: (e: unknown) => void }) =>
      opts?.onError?.(new ApiError(422, 'O Asaas não aceitou esta chave.')),
    )
    render(<IntegracoesTab />)

    fireEvent.click(screen.getByRole('button', { name: 'Conectar conta Asaas' }))
    expect(screen.getByText('sandbox.asaas.com')).toBeInTheDocument()
    fireEvent.change(screen.getByLabelText('Chave de API do Asaas'), { target: { value: '  $aact_hmlg_abcdefghijklmnopqrstuvwxyz  ' } })
    fireEvent.click(screen.getByRole('button', { name: 'Conectar' }))

    expect(h.conectar).toHaveBeenCalledWith('$aact_hmlg_abcdefghijklmnopqrstuvwxyz', expect.anything())
    expect(screen.getByRole('alert')).toHaveTextContent('O Asaas não aceitou esta chave.')
  })

  it('conta conectada: mostra qual é, a confirmação automática e as formas aceitas', async () => {
    h.wa = wa()
    h.pay = pay({ hasActiveAccount: true, onlinePaymentAllowedByPlan: true, account: contaConectada })
    render(<IntegracoesTab />)

    expect(screen.getByText('Barbearia do Zé')).toBeInTheDocument()
    expect(screen.getByText('Confirmação automática dos pagamentos ativa')).toBeInTheDocument()
    expect(screen.getByRole('switch', { name: 'Aceitar PIX' })).toBeChecked()
    expect(screen.getByRole('button', { name: 'Trocar conta Asaas' })).toBeInTheDocument()

    // O interruptor muda só o rascunho: grava ao salvar.
    fireEvent.click(screen.getByRole('switch', { name: 'Aceitar cartão' }))
    expect(screen.getByRole('switch', { name: 'Aceitar cartão' })).toBeChecked()
    expect(h.saveConta).not.toHaveBeenCalled()
    expect(screen.getByText('Alterações não salvas')).toBeInTheDocument()

    fireEvent.click(screen.getByRole('button', { name: 'Salvar configurações' }))
    await waitFor(() => expect(h.saveConta).toHaveBeenCalledWith({ cartao: true }))
    expect(h.savePay).not.toHaveBeenCalled()
    expect(h.saveWa).not.toHaveBeenCalled()
  })

  it('permite escolher se a edição do plano atualiza assinaturas existentes', async () => {
    h.wa = wa()
    h.pay = pay()
    render(<IntegracoesTab />)

    const atualizar = screen.getByRole('radio', { name: /Atualizar assinantes atuais/ })
    fireEvent.click(atualizar)
    expect(atualizar).toHaveAttribute('aria-checked', 'true')
    expect(h.savePay).not.toHaveBeenCalled()

    fireEvent.click(screen.getByRole('button', { name: 'Salvar configurações' }))
    await waitFor(() => expect(h.savePay).toHaveBeenCalledWith({ membershipPlanChangePolicy: 'update_existing' }))
  })

  it('salva de uma vez na ordem conta → pagamento online → WhatsApp', async () => {
    const ordem: string[] = []
    h.saveConta.mockImplementation(async () => void ordem.push('conta'))
    h.savePay.mockImplementation(async () => void ordem.push('pagamento'))
    h.saveWa.mockImplementation(async () => void ordem.push('whatsapp'))
    h.wa = wa({ account: { status: 'active', phoneNumber: '+5511999990000', displayName: 'Zé' } })
    h.pay = pay({ hasActiveAccount: true, onlinePaymentAllowedByPlan: true, account: contaConectada })
    render(<IntegracoesTab />)

    expect(screen.getByRole('button', { name: 'Salvar configurações' })).toBeDisabled()
    fireEvent.click(screen.getByRole('switch', { name: 'Usar WhatsApp próprio' }))
    fireEvent.click(screen.getByRole('switch', { name: 'Habilitar pagamento online' }))
    fireEvent.click(screen.getByRole('switch', { name: 'Aceitar PIX' }))
    fireEvent.click(screen.getByRole('button', { name: 'Salvar configurações' }))

    await waitFor(() => expect(ordem).toEqual(['conta', 'pagamento', 'whatsapp']))
    expect(h.saveConta).toHaveBeenCalledWith({ pix: false })
    expect(h.savePay).toHaveBeenCalledWith({ onlinePaymentEnabled: true })
    expect(h.saveWa).toHaveBeenCalledWith({ mode: 'tenant' })
  })

  it('erro ao salvar a conta: volta ao valor do servidor e não segue para as outras etapas', async () => {
    h.saveConta.mockRejectedValue(new ApiError(422, 'Cadastre uma chave Pix na conta.'))
    h.wa = wa()
    h.pay = pay({ hasActiveAccount: true, onlinePaymentAllowedByPlan: true, account: { ...contaConectada, pix: false } })
    render(<IntegracoesTab />)

    fireEvent.click(screen.getByRole('switch', { name: 'Aceitar PIX' }))
    fireEvent.click(screen.getByRole('radio', { name: /Atualizar assinantes atuais/ }))
    fireEvent.click(screen.getByRole('button', { name: 'Salvar configurações' }))

    await waitFor(() => expect(screen.getByRole('switch', { name: 'Aceitar PIX' })).not.toBeChecked())
    expect(h.savePay).not.toHaveBeenCalled()
    // A política continua no rascunho para tentar de novo.
    expect(screen.getByRole('radio', { name: /Atualizar assinantes atuais/ })).toHaveAttribute('aria-checked', 'true')
  })
})
