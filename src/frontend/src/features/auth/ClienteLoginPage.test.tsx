import { seedAuthState } from '@/test/auth-fixture'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router-dom'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { ClienteLoginPage } from './ClienteLoginPage'
import { useAuthStore } from '@/store/auth-store'

function stubFetch(ok: boolean) {
  vi.stubGlobal(
    'fetch',
    vi.fn(async () => {
      if (!ok) {
        return new Response(JSON.stringify({ message: 'E-mail/telefone ou senha inválidos.', errors: {} }), {
          status: 422,
          headers: { 'Content-Type': 'application/json' },
        })
      }
      return new Response(
        JSON.stringify({
          token: 't1',
          cliente: {
            id: 'c1', nome: 'Thiago Prado', telefone: '(11) 98712-4432', clienteDesde: '2023-03-12',
            visitas: 1, faltas: 0, fidelidadeSelos: 0, creditos: 0,
          },
        }),
        { headers: { 'Content-Type': 'application/json' } },
      )
    }),
  )
}

function renderPage(path = '/login') {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  return render(
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={[path]}>
        <ClienteLoginPage />
      </MemoryRouter>
    </QueryClientProvider>,
  )
}

describe('ClienteLoginPage', () => {
  beforeEach(() => {
    seedAuthState({ adminToken: null, admin: null, clienteToken: null, cliente: null })
  })
  afterEach(() => vi.unstubAllGlobals())

  it('faz login e guarda a sessão do cliente', async () => {
    stubFetch(true)
    const user = userEvent.setup()
    renderPage()

    await user.type(screen.getByLabelText('E-mail ou telefone'), 'thiago.prado@gmail.com')
    await user.type(screen.getByLabelText('Senha'), 'senha1234')
    await user.click(screen.getByRole('button', { name: 'Entrar' }))

    await waitFor(() => expect(useAuthStore.getState().cliente?.id).toBe('c1'))
    expect(useAuthStore.getState().clienteToken).toBe('t1')
  })

  it('exibe o NOME DA BARBEARIA (tenant) na arte, não uma marca fixa', async () => {
    // GET /api/barbearia devolve o nome do tenant; o login deve mostrá-lo.
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: string) => {
        const url = String(input)
        if (url.includes('/api/barbearia')) {
          return new Response(JSON.stringify({ id: 't1', nome: 'Barbearia Imperial', horarios: [] }), {
            headers: { 'Content-Type': 'application/json' },
          })
        }
        return new Response(JSON.stringify({ ativo: false }), { headers: { 'Content-Type': 'application/json' } })
      }),
    )
    renderPage()
    // O nome real fica no DOM (o uppercase é só CSS).
    expect(await screen.findByText('Barbearia Imperial')).toBeInTheDocument()
  })

  it('oferece o link "Esqueci minha senha" apontando para a recuperação do cliente', () => {
    stubFetch(true)
    renderPage()
    const link = screen.getByRole('link', { name: 'Esqueci minha senha' })
    expect(link).toHaveAttribute('href', '/recuperar-senha')
  })

  it('explica que o Google não foi associado à ficha existente e não abre sessão', () => {
    stubFetch(true)
    renderPage('/login?erro=google_conflito_conta')

    expect(screen.getByText('Não foi possível associar esta conta Google. Entre com e-mail ou telefone e senha, ou fale com a barbearia.')).toBeInTheDocument()
    expect(useAuthStore.getState().cliente).toBeNull()
    expect(useAuthStore.getState().clienteToken).toBeNull()
    expect(screen.getByLabelText('E-mail ou telefone')).toBeEnabled()
    expect(screen.getByRole('link', { name: 'Esqueci minha senha' })).toHaveAttribute('href', '/recuperar-senha')
  })

  it('mostra o erro do backend e não abre sessão quando a senha é inválida', async () => {
    stubFetch(false)
    const user = userEvent.setup()
    renderPage()

    await user.type(screen.getByLabelText('E-mail ou telefone'), 'x@y.com')
    await user.type(screen.getByLabelText('Senha'), 'errada')
    await user.click(screen.getByRole('button', { name: 'Entrar' }))

    expect(await screen.findByText('E-mail/telefone ou senha inválidos.')).toBeInTheDocument()
    expect(useAuthStore.getState().cliente).toBeNull()
  })
})
