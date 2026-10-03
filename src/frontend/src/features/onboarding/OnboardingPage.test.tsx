import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { OnboardingPage } from './OnboardingPage'

const api = vi.hoisted(() => ({
  fetchPlans: vi.fn(async () => [
    { id: 'p1', nome: 'Start', preco: '99.90', priceOnRequest: false, billingInterval: 'monthly', trialDays: 7, maxBarbers: 3, maxUsers: 2, features: [] },
  ]),
  fetchTerms: vi.fn(async () => ({ termsVersion: '1', privacyVersion: '1' })),
  checkSubdomain: vi.fn(async () => ({ subdomain: 'navalha', available: true, reason: null })),
  fetchPhoneConfig: vi.fn(async () => ({ provider: 'whatsapp', channel: 'whatsapp' })),
  sendPhoneCode: vi.fn(async () => ({ message: 'ok' })),
  reportPhoneDiagnostic: vi.fn(async () => ({ ok: true })),
  verifyPhone: vi.fn(async () => ({ verified: false, verificationToken: '' })),
  registerTenant: vi.fn(),
}))
vi.mock('./api', () => api)

function renderOnboarding() {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  return render(
    <QueryClientProvider client={qc}>
      <OnboardingPage />
    </QueryClientProvider>,
  )
}

function senhas(): HTMLInputElement[] {
  return Array.from(document.querySelectorAll('input[type="password"]')) as HTMLInputElement[]
}

async function preencherProprietario(user: ReturnType<typeof userEvent.setup>) {
  const textos = screen.getAllByRole('textbox') // [nome, email]
  await user.type(textos[0], 'João Silva')
  await user.type(textos[1], 'joao@x.com')
  await user.type(screen.getByPlaceholderText('(11) 99999-9999'), '11999998888')
  const [pwd, confirm] = senhas()
  await user.type(pwd, 'abcd1234')
  await user.type(confirm, 'abcd1234')
}

describe('OnboardingPage', () => {
  beforeEach(() => vi.clearAllMocks())
  afterEach(() => vi.clearAllMocks())

  it('campos do proprietário têm label associada (a11y — getByLabelText)', () => {
    renderOnboarding()
    expect(screen.getByLabelText('Seu nome')).toBeInTheDocument()
    expect(screen.getByLabelText('E-mail')).toBeInTheDocument()
    expect(screen.getByLabelText('Telefone (WhatsApp)')).toBeInTheDocument()
    expect(screen.getByLabelText('Senha')).toBeInTheDocument()
    expect(screen.getByLabelText('Confirmar senha')).toBeInTheDocument()
  })

  it('valida os dados do proprietário (obrigatórios, senha fraca, confirmação)', async () => {
    const user = userEvent.setup()
    renderOnboarding()

    await user.click(screen.getByRole('button', { name: 'Continuar' }))
    expect(screen.getByText('Preencha seus dados corretamente e informe um telefone válido.')).toBeInTheDocument()

    const textos = screen.getAllByRole('textbox')
    await user.type(textos[0], 'João Silva')
    await user.type(textos[1], 'joao@x.com')
    await user.type(screen.getByPlaceholderText('(11) 99999-9999'), '11999998888')
    await user.type(senhas()[0], 'abc') // fraca
    await user.click(screen.getByRole('button', { name: 'Continuar' }))
    expect(screen.getByText('A senha deve ter ao menos 8 caracteres.')).toBeInTheDocument()

    await user.clear(senhas()[0])
    await user.type(senhas()[0], 'abcd1234')
    await user.type(senhas()[1], 'diferente9')
    await user.click(screen.getByRole('button', { name: 'Continuar' }))
    expect(screen.getByText('As senhas não conferem.')).toBeInTheDocument()
  })

  it('mostra erro quando o código OTP está incorreto (não falha em silêncio)', async () => {
    const user = userEvent.setup()
    renderOnboarding()

    // Passo 0 — proprietário
    await preencherProprietario(user)
    await user.click(screen.getByRole('button', { name: 'Continuar' }))

    // Passo 1 — barbearia + subdomínio disponível (debounce)
    await user.type(screen.getAllByRole('textbox')[0], 'Barbearia do João')
    await user.type(screen.getByPlaceholderText('navalha'), 'navalha')
    await waitFor(() => expect(screen.getByText('✓ disponível')).toBeInTheDocument())
    await user.click(screen.getByRole('button', { name: 'Continuar' }))

    // Passo 2 — plano
    await user.click(await screen.findByText('Start'))
    await user.click(screen.getByRole('button', { name: 'Continuar' }))

    // Passo 3 — telefone/OTP
    await user.click(screen.getByRole('button', { name: 'Enviar código por WhatsApp' }))
    await user.type(await screen.findByPlaceholderText('000000'), '000000')
    await user.click(screen.getByRole('button', { name: 'Verificar' }))

    expect(await screen.findByText('Código inválido. Verifique e tente novamente.')).toBeInTheDocument()
    expect(api.verifyPhone).toHaveBeenCalledWith('(11) 99999-8888', { code: '000000' })
  })
})
