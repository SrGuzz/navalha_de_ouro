import { seedAuthState } from '@/test/auth-fixture'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router-dom'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { stubBrowserApis } from '@/features/landing/test-utils'
import { ClienteRegisterPage } from './ClienteRegisterPage'
import { useAuthStore } from '@/store/auth-store'

stubBrowserApis({ reducedMotion: true })

let escritas: Array<{ url: string; body: Record<string, unknown> }> = []

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } })

/** Backend simulado: e-mail "ja@ex.com" já tem conta; código de e-mail certo é 654321. */
function stubFetch(opcoes: { registrar?: Response } = {}) {
  vi.stubGlobal(
    'fetch',
    vi.fn(async (input: string, init?: RequestInit) => {
      const url = String(input)
      const method = init?.method ?? 'GET'
      if (method === 'GET') {
        if (url.includes('/phone-verification/config')) return json({ provider: 'whatsapp', channel: 'whatsapp' })
        return json({ ativo: false }) // google/status, barbearia
      }
      const body = JSON.parse(String(init?.body ?? '{}'))
      escritas.push({ url, body })
      if (url.includes('/email/check')) {
        return body.email === 'ja@ex.com'
          ? json({ message: 'x', errors: { email: ['Já existe uma conta com este e-mail. Entre ou recupere sua senha.'] } }, 422)
          : json({ valid: true })
      }
      if (url.includes('/email/send')) return json({ message: 'ok', resendAfter: 60 })
      if (url.includes('/email/verify')) {
        return body.code === '654321'
          ? json({ verified: true, verificationToken: 'email-token' })
          : json({ message: 'x', errors: { code: ['Código incorreto. Confira e digite novamente.'] } }, 422)
      }
      if (url.includes('/phone-verification/send')) return json({ message: 'Código enviado.' })
      if (url.includes('/phone-verification/verify')) return json({ verified: true, verificationToken: 'phone-token' })
      if (url.includes('/registrar')) {
        return (
          opcoes.registrar?.clone() ??
          json(
            {
              token: 't1',
              cliente: {
                id: 'c99', nome: 'Maria Souza', telefone: '(11) 90000-1234', email: 'maria@ex.com',
                clienteDesde: '2026-08-15', visitas: 0, faltas: 0, fidelidadeSelos: 0, creditos: 0,
              },
            },
            201,
          )
        )
      }
      return json({}, 404)
    }),
  )
}

function renderPage() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  return render(
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={['/cadastrar']}>
        <ClienteRegisterPage />
      </MemoryRouter>
    </QueryClientProvider>,
  )
}

type User = ReturnType<typeof userEvent.setup>
const continuar = () => screen.getByRole('button', { name: /^Continuar/ })

async function preencherDados(user: User, email = 'maria@ex.com') {
  await user.type(screen.getByLabelText('Nome'), 'Maria Souza')
  await user.type(screen.getByLabelText('E-mail'), email)
  await user.type(screen.getByLabelText('Telefone'), '(11) 90000-1234')
  await user.type(screen.getByLabelText('CPF'), '11144477735')
  await user.type(screen.getByLabelText('Senha'), 'segredo123')
  await user.type(screen.getByLabelText('Confirmar senha'), 'segredo123')
  await waitFor(() => expect(continuar()).toBeEnabled()) // checagem do e-mail no servidor
}

async function digitarCodigo(user: User, codigo: string) {
  const grupo = await screen.findByRole('group', { name: 'Código de verificação' })
  await user.type(within(grupo).getByLabelText('Dígito 1 de 6'), codigo)
}

async function confirmarEmail(user: User) {
  await user.click(await screen.findByRole('button', { name: 'Enviar código por e-mail' }))
  await digitarCodigo(user, '654321')
  expect(await screen.findByText('E-mail confirmado')).toBeInTheDocument()
  await user.click(continuar())
}

async function confirmarTelefone(user: User) {
  await user.click(await screen.findByRole('button', { name: 'Enviar código por WhatsApp' }))
  await digitarCodigo(user, '123456')
  expect(await screen.findByText('Telefone verificado')).toBeInTheDocument()
}

describe('ClienteRegisterPage', () => {
  beforeEach(() => {
    escritas = []
    seedAuthState({ adminToken: null, admin: null, clienteToken: null, cliente: null })
  })
  afterEach(() => vi.unstubAllGlobals())

  it('confirma e-mail e telefone, cria a conta e já abre a sessão do cliente', async () => {
    stubFetch()
    const user = userEvent.setup()
    renderPage()

    await preencherDados(user)
    await user.click(continuar())
    await confirmarEmail(user)
    await confirmarTelefone(user)
    await user.click(screen.getByRole('button', { name: 'Criar conta' }))

    await waitFor(() => expect(useAuthStore.getState().cliente?.id).toBe('c99'))
    const cadastro = escritas.find((w) => w.url.includes('/registrar'))
    // CPF vai só com os dígitos; os dois tokens de confirmação vão juntos.
    expect(cadastro?.body).toMatchObject({
      nome: 'Maria Souza', email: 'maria@ex.com', cpf: '11144477735', password: 'segredo123',
      verificationToken: 'phone-token', emailVerificationToken: 'email-token',
    })
  })

  it('mostra o erro de cada campo no próprio input e não avança', async () => {
    stubFetch()
    const user = userEvent.setup()
    renderPage()

    const telefone = screen.getByLabelText('Telefone')
    await user.type(telefone, '10999999999')
    expect(telefone).toHaveValue('(10) 99999-9999')
    await user.type(screen.getByLabelText('CPF'), '111.111.111-11')
    await user.type(screen.getByLabelText('Senha'), 'segredo123')
    await user.type(screen.getByLabelText('Confirmar senha'), 'outra12345')
    await user.click(continuar())

    expect(screen.getByLabelText('Nome')).toHaveAccessibleDescription('Informe seu nome.')
    expect(telefone).toHaveAccessibleDescription('Confira o DDD e o número.')
    expect(screen.getByLabelText('CPF')).toHaveAccessibleDescription('CPF inválido. Confira os números.')
    expect(screen.getByText('As senhas não conferem.')).toBeInTheDocument()
    expect(screen.getByLabelText('Nome')).toBeInTheDocument() // continua no primeiro passo
    expect(escritas.some((w) => w.url.includes('/email/send') || w.url.includes('/registrar'))).toBe(false)
  })

  it('avisa no campo quando o e-mail já tem conta nesta barbearia', async () => {
    stubFetch()
    const user = userEvent.setup()
    renderPage()

    await user.type(screen.getByLabelText('E-mail'), 'ja@ex.com')
    expect(await screen.findByText('Já existe uma conta com este e-mail. Entre ou recupere sua senha.')).toBeInTheDocument()
    expect(screen.getByLabelText('E-mail')).toHaveAttribute('aria-invalid', 'true')
  })

  it('não avança sem confirmar o e-mail e mostra código incorreto', async () => {
    stubFetch()
    const user = userEvent.setup()
    renderPage()

    await preencherDados(user)
    await user.click(continuar())
    expect(await screen.findByText('maria@ex.com')).toBeInTheDocument()

    await user.click(continuar())
    expect(await screen.findByText('Confirme seu e-mail para continuar.')).toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: 'Enviar código por e-mail' }))
    await digitarCodigo(user, '111111')
    expect(await screen.findByText('Código incorreto. Confira e digite novamente.')).toBeInTheDocument()
  })

  it('volta ao campo com erro quando o servidor recusa o cadastro', async () => {
    stubFetch({
      registrar: json({ message: 'x', errors: { telefone: ['Já existe uma conta com esse telefone.'] } }, 422),
    })
    const user = userEvent.setup()
    renderPage()

    await preencherDados(user)
    await user.click(continuar())
    await confirmarEmail(user)
    await confirmarTelefone(user)
    await user.click(screen.getByRole('button', { name: 'Criar conta' }))

    expect(await screen.findByLabelText('Telefone')).toHaveAccessibleDescription('Já existe uma conta com esse telefone.')
    expect(useAuthStore.getState().cliente).toBeNull()
  })
})
