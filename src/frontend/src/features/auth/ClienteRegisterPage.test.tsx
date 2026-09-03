import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router-dom'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { ClienteRegisterPage } from './ClienteRegisterPage'
import { useAuthStore } from '@/store/auth-store'

let escritas: Array<{ url: string; body: Record<string, unknown> }> = []

function stubFetch(ok: boolean) {
  vi.stubGlobal(
    'fetch',
    vi.fn(async (input: string, init?: RequestInit) => {
      const method = init?.method ?? 'GET'
      if (method === 'GET') {
        // GET /api/auth/google/status
        return new Response(JSON.stringify({ ativo: false }), { headers: { 'Content-Type': 'application/json' } })
      }
      escritas.push({ url: String(input), body: JSON.parse(String(init?.body ?? '{}')) })
      if (!ok) {
        return new Response(JSON.stringify({ message: 'Já existe uma conta com esse e-mail.', errors: {} }), {
          status: 422,
          headers: { 'Content-Type': 'application/json' },
        })
      }
      return new Response(
        JSON.stringify({
          token: 't1',
          cliente: {
            id: 'c99', nome: 'Maria Souza', telefone: '(11) 90000-1234', email: 'maria@ex.com',
            clienteDesde: '2026-08-15', visitas: 0, faltas: 0, fidelidadeSelos: 0, creditos: 0,
          },
        }),
        { status: 201, headers: { 'Content-Type': 'application/json' } },
      )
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

describe('ClienteRegisterPage', () => {
  beforeEach(() => {
    escritas = []
    useAuthStore.setState({ adminToken: null, admin: null, clienteToken: null, cliente: null })
  })
  afterEach(() => vi.unstubAllGlobals())

  it('cria a conta e já abre a sessão do cliente', async () => {
    stubFetch(true)
    const user = userEvent.setup()
    renderPage()

    await user.type(screen.getByLabelText('Nome'), 'Maria Souza')
    await user.type(screen.getByLabelText('E-mail'), 'maria@ex.com')
    await user.type(screen.getByLabelText('Telefone'), '(11) 90000-1234')
    await user.type(screen.getByLabelText('CPF'), '11144477735')
    await user.type(screen.getByLabelText('Senha'), 'segredo123')
    await user.type(screen.getByLabelText('Confirmar senha'), 'segredo123')
    await user.click(screen.getByRole('button', { name: 'Criar conta' }))

    await waitFor(() => expect(useAuthStore.getState().cliente?.id).toBe('c99'))
    const cadastro = escritas.find((w) => w.url.includes('/registrar'))
    // CPF vai só com os dígitos para o backend.
    expect(cadastro?.body).toMatchObject({ nome: 'Maria Souza', email: 'maria@ex.com', cpf: '11144477735', password: 'segredo123' })
  })

  it('recusa e não envia quando o CPF é inválido', async () => {
    stubFetch(true)
    const user = userEvent.setup()
    renderPage()

    await user.type(screen.getByLabelText('Nome'), 'Maria Souza')
    await user.type(screen.getByLabelText('E-mail'), 'maria@ex.com')
    await user.type(screen.getByLabelText('Telefone'), '(11) 90000-1234')
    await user.type(screen.getByLabelText('CPF'), '111.111.111-11')
    await user.type(screen.getByLabelText('Senha'), 'segredo123')
    await user.type(screen.getByLabelText('Confirmar senha'), 'segredo123')
    await user.click(screen.getByRole('button', { name: 'Criar conta' }))

    expect(await screen.findByText('CPF inválido. Confira os números.')).toBeInTheDocument()
    expect(escritas.some((w) => w.url.includes('/registrar'))).toBe(false)
  })

  it('formata e recusa o cadastro quando o telefone é inválido', async () => {
    stubFetch(true)
    const user = userEvent.setup()
    renderPage()

    const telefone = screen.getByLabelText('Telefone')
    await user.type(telefone, '10999999999')
    expect(telefone).toHaveValue('(10) 99999-9999')
    await user.click(screen.getByRole('button', { name: 'Criar conta' }))

    expect(await screen.findByText('Telefone inválido. Informe um DDD e número válidos.')).toBeInTheDocument()
    expect(escritas.some((w) => w.url.includes('/registrar'))).toBe(false)
  })

  it('recusa e não envia quando as senhas não coincidem', async () => {
    stubFetch(true)
    const user = userEvent.setup()
    renderPage()

    await user.type(screen.getByLabelText('Nome'), 'Maria Souza')
    await user.type(screen.getByLabelText('E-mail'), 'maria@ex.com')
    await user.type(screen.getByLabelText('Telefone'), '(11) 90000-1234')
    await user.type(screen.getByLabelText('CPF'), '11144477735')
    await user.type(screen.getByLabelText('Senha'), 'segredo123')
    await user.type(screen.getByLabelText('Confirmar senha'), 'outra12345')
    await user.click(screen.getByRole('button', { name: 'Criar conta' }))

    expect(await screen.findByText('As senhas não coincidem.')).toBeInTheDocument()
    expect(escritas.some((w) => w.url.includes('/registrar'))).toBe(false)
    expect(useAuthStore.getState().cliente).toBeNull()
  })

  it('mostra o erro do backend quando o e-mail já existe', async () => {
    stubFetch(false)
    const user = userEvent.setup()
    renderPage()

    await user.type(screen.getByLabelText('Nome'), 'Maria Souza')
    await user.type(screen.getByLabelText('E-mail'), 'maria@ex.com')
    await user.type(screen.getByLabelText('Telefone'), '(11) 90000-1234')
    await user.type(screen.getByLabelText('CPF'), '11144477735')
    await user.type(screen.getByLabelText('Senha'), 'segredo123')
    await user.type(screen.getByLabelText('Confirmar senha'), 'segredo123')
    await user.click(screen.getByRole('button', { name: 'Criar conta' }))

    expect(await screen.findByText('Já existe uma conta com esse e-mail.')).toBeInTheDocument()
    expect(useAuthStore.getState().cliente).toBeNull()
  })
})
