import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { stubBrowserApis } from '@/features/landing/test-utils'
import { ApiError } from '@/lib/http'
import { OnboardingPage } from './OnboardingPage'
import { sugestaoEmail, validarEmail, validarTelefone, forcaSenha, subdominioDoNome } from './cadastro/validacao'

stubBrowserApis({ reducedMotion: true })

const subdominioLivre = async (sub: string) => ({ subdomain: sub, available: true, reason: null as string | null })
const api = vi.hoisted(() => ({
  fetchPlans: vi.fn(async () => [
    { id: 'p1', nome: 'Start', preco: '99.90', priceOnRequest: false, billingInterval: 'monthly', trialDays: 7, maxBarbers: 3, maxUsers: 2, features: [] },
  ]),
  fetchTerms: vi.fn(async () => ({ termsVersion: '1', privacyVersion: '1' })),
  checkSubdomain: vi.fn(async (sub: string) => ({ subdomain: sub, available: true, reason: null as string | null })),
  fetchPhoneConfig: vi.fn(async () => ({ provider: 'whatsapp', channel: 'whatsapp' })),
  sendPhoneCode: vi.fn(async () => ({ message: 'ok' })),
  reportPhoneDiagnostic: vi.fn(async () => ({ ok: true })),
  verifyPhone: vi.fn(async () => ({ verified: false, verificationToken: '' })),
  registerTenant: vi.fn(),
  checkEmail: vi.fn(async () => ({ valid: true, jaTemBarbearia: false as boolean })),
  checkPhone: vi.fn(async () => ({ valid: true, jaTemBarbearia: false as boolean })),
  checkDocument: vi.fn(async () => ({ valid: true, jaTemBarbearia: false as boolean })),
  googleHandoff: vi.fn(),
  sendEmailCode: vi.fn(async () => ({ message: 'ok', resendAfter: 60 })),
  verifyEmailCode: vi.fn(async () => ({ verified: true, verificationToken: 'email-tok' })),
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

type User = ReturnType<typeof userEvent.setup>
const continuar = () => screen.getByRole('button', { name: /^Continuar/ })

async function preencherProprietario(user: User) {
  await user.type(screen.getByLabelText('Seu nome'), 'João Silva')
  await user.type(screen.getByLabelText('E-mail'), 'joao@x.com')
  await user.type(screen.getByLabelText('Telefone (WhatsApp)'), '11999998888')
  await user.type(screen.getByLabelText('Senha'), 'abcd1234')
  await user.type(screen.getByLabelText('Confirmar senha'), 'abcd1234')
}

async function avancarProprietario(user: User) {
  await preencherProprietario(user)
  await waitFor(() => expect(continuar()).toBeEnabled()) // espera a checagem do e-mail no servidor
  await user.click(continuar())
}

async function irAteEmail(user: User) {
  await avancarProprietario(user)
  await user.type(await screen.findByLabelText('Nome da barbearia'), 'Barbearia do João')
  await waitFor(() => expect(screen.getByText('Disponível')).toBeInTheDocument())
  await user.click(continuar())
  await user.click(await screen.findByRole('radio', { name: /Start/ }))
  await user.click(continuar())
}

async function irAteTelefone(user: User) {
  await irAteEmail(user)
  await user.click(await screen.findByRole('button', { name: 'Enviar código por e-mail' }))
  await user.type(within(await screen.findByRole('group', { name: 'Código de verificação' })).getByLabelText('Dígito 1 de 6'), '654321')
  expect(await screen.findByText('E-mail confirmado')).toBeInTheDocument()
  await user.click(continuar())
}

describe('OnboardingPage', () => {
  beforeEach(() => {
    // reset (e não só clear): implementações "Once" não consumidas não vazam para o próximo teste
    vi.resetAllMocks()
    api.checkSubdomain.mockImplementation(subdominioLivre)
  })
  afterEach(() => vi.clearAllMocks())

  it('campos do proprietário têm label associada (a11y — getByLabelText)', () => {
    renderOnboarding()
    expect(screen.getByLabelText('Seu nome')).toBeInTheDocument()
    expect(screen.getByLabelText('E-mail')).toBeInTheDocument()
    expect(screen.getByLabelText('Telefone (WhatsApp)')).toBeInTheDocument()
    expect(screen.getByLabelText('Senha')).toBeInTheDocument()
    expect(screen.getByLabelText('Confirmar senha')).toBeInTheDocument()
  })

  it('mantém "Continuar" desabilitado e diz o que falta até o passo estar completo', async () => {
    const user = userEvent.setup()
    renderOnboarding()

    expect(continuar()).toBeDisabled()
    expect(screen.getByRole('status')).toHaveTextContent('Informe seu nome.')

    await user.type(screen.getByLabelText('Seu nome'), 'João Silva')
    expect(screen.getByRole('status')).toHaveTextContent('Informe seu e-mail.')

    // Campo tocado e deixado vazio mostra o erro no próprio campo.
    await user.click(screen.getByLabelText('Telefone (WhatsApp)'))
    await user.tab()
    expect(screen.getByLabelText('Telefone (WhatsApp)')).toHaveAccessibleDescription('Informe seu telefone com DDD.')
    expect(screen.getByText('Passo 1 de 6')).toBeInTheDocument()
  })

  it('quem já tem barbearia é avisado de que a nova unidade não tem teste grátis', async () => {
    const user = userEvent.setup()
    api.checkEmail.mockResolvedValue({ valid: true, jaTemBarbearia: true })
    renderOnboarding()
    await avancarProprietario(user)
    await user.type(await screen.findByLabelText('Nome da barbearia'), 'Barbearia do João')
    await waitFor(() => expect(screen.getByText('Disponível')).toBeInTheDocument())
    await user.click(continuar())

    expect(await screen.findByText(/Esta nova unidade não tem teste grátis/)).toBeInTheDocument()
  })

  it('preenche nome e e-mail confirmado ao voltar do Google e deixa a senha opcional', async () => {
    const user = userEvent.setup()
    api.googleHandoff.mockResolvedValueOnce({ nome: 'Joana Google', email: 'joana@gmail.com', emailVerificationToken: 'tok-google' })
    window.history.replaceState(null, '', '/cadastrar-barbearia#google=abc')
    renderOnboarding()

    expect(await screen.findByDisplayValue('joana@gmail.com')).toHaveAttribute('readonly')
    expect(screen.getByLabelText('Seu nome')).toHaveValue('Joana Google')
    expect(api.googleHandoff).toHaveBeenCalledWith('abc')
    expect(window.location.hash).toBe('')
    expect(screen.getByText(/Conectado com o Google/)).toBeInTheDocument()

    await user.type(screen.getByLabelText('Telefone (WhatsApp)'), '11999998888')
    await waitFor(() => expect(continuar()).toBeEnabled())
  })

  it('valida senha fraca e confirmação diferente', async () => {
    const user = userEvent.setup()
    renderOnboarding()

    await user.type(screen.getByLabelText('Senha'), 'abc')
    await user.tab()
    expect(screen.getByText('A senha precisa ter ao menos 8 caracteres.')).toBeInTheDocument()
    expect(screen.getByText('Fraca')).toBeInTheDocument()

    await user.clear(screen.getByLabelText('Senha'))
    await user.type(screen.getByLabelText('Senha'), 'abcd1234')
    await user.type(screen.getByLabelText('Confirmar senha'), 'diferente9')
    await user.tab()
    expect(screen.getByText('As senhas não conferem.')).toBeInTheDocument()
  })

  it('valida o e-mail e sugere a correção de domínio digitado errado', async () => {
    const user = userEvent.setup()
    renderOnboarding()
    const email = screen.getByLabelText('E-mail')

    await user.type(email, 'joao')
    await user.tab()
    expect(email).toHaveAccessibleDescription('Falta o "@" no e-mail.')

    await user.clear(email)
    await user.type(email, 'joao@gmial.com')
    await user.click(screen.getByRole('button', { name: /Você quis dizer joao@gmail.com/ }))
    expect(email).toHaveValue('joao@gmail.com')
    expect(email).not.toHaveAttribute('aria-invalid')
  })

  it('sugere o endereço pelo nome e oferece alternativas quando já está em uso', async () => {
    const user = userEvent.setup()
    api.checkSubdomain.mockImplementation(async (sub: string) => ({
      subdomain: sub,
      available: sub !== 'barbearia-do-joao',
      reason: sub === 'barbearia-do-joao' ? 'taken' : null,
    }))
    renderOnboarding()
    await avancarProprietario(user)

    await user.type(await screen.findByLabelText('Nome da barbearia'), 'Barbearia do João')
    const endereco = screen.getByLabelText('Endereço da barbearia')
    expect(endereco).toHaveValue('barbearia-do-joao')
    expect(await screen.findByText('Este endereço já está em uso por outra barbearia.')).toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: 'barbearia-do-joao-oficial' }))
    expect(endereco).toHaveValue('barbearia-do-joao-oficial')
    expect(await screen.findByText('Disponível')).toBeInTheDocument()
  })

  it('confere o e-mail no servidor (RFC + DNS) e mostra o erro no campo', async () => {
    const user = userEvent.setup()
    api.checkEmail.mockRejectedValueOnce(
      new ApiError(422, 'x', { email: ['O domínio deste e-mail não recebe mensagens. Confira se digitou certo.'] }),
    )
    renderOnboarding()

    await user.type(screen.getByLabelText('E-mail'), 'joao@dominio-falso.com')
    expect(await screen.findByText('O domínio deste e-mail não recebe mensagens. Confira se digitou certo.')).toBeInTheDocument()
    expect(api.checkEmail).toHaveBeenCalledWith('joao@dominio-falso.com')
    expect(screen.getByLabelText('E-mail')).toHaveAttribute('aria-invalid', 'true')
  })

  it('confirma o e-mail por código antes do telefone', async () => {
    const user = userEvent.setup()
    api.verifyEmailCode.mockRejectedValueOnce(
      new ApiError(422, 'x', { code: ['Código incorreto. Confira e digite novamente.'] }),
    )
    renderOnboarding()
    await irAteEmail(user)

    expect(screen.getByText('Passo 4 de 6')).toBeInTheDocument()
    expect(await screen.findByText('joao@x.com')).toBeInTheDocument()
    await user.click(continuar())
    expect(await screen.findByText('Confirme seu e-mail para continuar.')).toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: 'Enviar código por e-mail' }))
    expect(api.sendEmailCode).toHaveBeenCalledWith('joao@x.com')
    const grupo = await screen.findByRole('group', { name: 'Código de verificação' })
    await user.type(within(grupo).getByLabelText('Dígito 1 de 6'), '111111')
    expect(await screen.findByText('Código incorreto. Confira e digite novamente.')).toBeInTheDocument()

    await user.type(within(grupo).getByLabelText('Dígito 1 de 6'), '654321')
    expect(await screen.findByText('E-mail confirmado')).toBeInTheDocument()
    expect(api.verifyEmailCode).toHaveBeenLastCalledWith('joao@x.com', '654321')
    await user.click(continuar())
    expect(await screen.findByRole('button', { name: 'Enviar código por WhatsApp' })).toBeInTheDocument()
  })

  it('bloqueia o botão e mostra carregando enquanto envia o código', async () => {
    const user = userEvent.setup()
    let liberar!: () => void
    api.sendPhoneCode.mockImplementationOnce(() => new Promise((r) => (liberar = () => r({ message: 'ok' }))))
    renderOnboarding()
    await irAteTelefone(user)

    await user.click(await screen.findByRole('button', { name: 'Enviar código por WhatsApp' }))
    const enviando = screen.getByRole('button', { name: 'Enviando código…' })
    expect(enviando).toBeDisabled()
    await user.click(enviando)
    expect(api.sendPhoneCode).toHaveBeenCalledTimes(1)

    liberar()
    expect(await screen.findByRole('group', { name: 'Código de verificação' })).toBeInTheDocument()
    expect(screen.getByText(/Reenviar em \d:\d\d/)).toBeInTheDocument()
  })

  it('mostra erro quando o código OTP está incorreto (não falha em silêncio)', async () => {
    const user = userEvent.setup()
    renderOnboarding()
    await irAteTelefone(user)

    await user.click(await screen.findByRole('button', { name: 'Enviar código por WhatsApp' }))
    const grupo = await screen.findByRole('group', { name: 'Código de verificação' })
    await user.type(within(grupo).getByLabelText('Dígito 1 de 6'), '000000')

    expect(await screen.findByText('Código incorreto. Confira e digite novamente.')).toBeInTheDocument()
    expect(api.verifyPhone).toHaveBeenCalledWith('(11) 99999-8888', { code: '000000' })
  })

  it('leva ao campo com erro quando o servidor recusa o cadastro', async () => {
    const user = userEvent.setup()
    api.verifyPhone.mockResolvedValueOnce({ verified: true, verificationToken: 'tok' })
    api.registerTenant.mockRejectedValueOnce(
      new ApiError(422, 'O e-mail informado é inválido.', { 'owner.email': ['O e-mail informado é inválido.'] }),
    )
    renderOnboarding()
    await irAteTelefone(user)

    await user.click(await screen.findByRole('button', { name: 'Enviar código por WhatsApp' }))
    await user.type(within(await screen.findByRole('group', { name: 'Código de verificação' })).getByLabelText('Dígito 1 de 6'), '123456')
    expect(await screen.findByText('Telefone verificado')).toBeInTheDocument()
    await user.click(continuar())

    // Plano pago: documento e aceite são obrigatórios; até lá não dá para criar.
    expect(await screen.findByRole('button', { name: 'Criar barbearia' })).toBeDisabled()
    expect(screen.getByRole('status')).toHaveTextContent('Informe o CPF ou CNPJ do responsável.')
    expect(api.registerTenant).not.toHaveBeenCalled()

    await user.type(await screen.findByLabelText('CPF ou CNPJ do responsável pela cobrança'), '52998224725')
    await user.click(screen.getByRole('radio', { name: /Boleto/ }))
    await user.click(screen.getByRole('checkbox'))
    await user.click(screen.getByRole('button', { name: 'Criar barbearia' }))

    expect(await screen.findByText('Passo 1 de 6')).toBeInTheDocument()
    expect(await screen.findByLabelText('E-mail')).toHaveAccessibleDescription('O e-mail informado é inválido.')
    expect(api.registerTenant).toHaveBeenCalledWith(
      expect.objectContaining({ emailVerificationToken: 'email-tok', verificationToken: 'tok', billingType: 'BOLETO', billingDocument: '52998224725' }),
    )
    expect(screen.getByLabelText('E-mail')).toHaveValue('joao@x.com')
  })
})

describe('validações do cadastro', () => {
  it('e-mail: formato e sugestão', () => {
    expect(validarEmail('joao@gmail.com')).toBeNull()
    expect(validarEmail('joao@gmail')).toBe('Falta o final do domínio (ex.: .com).')
    expect(validarEmail('jo ao@gmail.com')).toBe('O e-mail não pode ter espaços.')
    expect(sugestaoEmail('ana@hotmial.com')).toBe('ana@hotmail.com')
    expect(sugestaoEmail('maria@hotmail')).toBe('maria@hotmail.com')
    expect(sugestaoEmail('ana@empresa.com.br')).toBeNull()
  })

  it('telefone: mensagens específicas', () => {
    expect(validarTelefone('(11) 9999')).toBe('Número incompleto: informe DDD + número.')
    expect(validarTelefone('(11) 89999-8888')).toBe('Celular precisa começar com 9 depois do DDD.')
    expect(validarTelefone('(11) 99999-8888')).toBeNull()
  })

  it('força da senha e endereço sugerido', () => {
    expect(forcaSenha('abc').nivel).toBe(1)
    expect(forcaSenha('Senha-Forte-2026').nivel).toBe(4)
    expect(subdominioDoNome('Barbearia São José!')).toBe('barbearia-sao-jose')
  })
})
