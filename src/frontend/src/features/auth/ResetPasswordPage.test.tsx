import { afterEach, describe, expect, it, vi } from 'vitest'
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router-dom'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { ResetPasswordPage } from './ResetPasswordPage'

let chamadas: Array<{ url: string; body: Record<string, unknown> }> = []

function stubFetch(status = 200) {
  chamadas = []
  vi.stubGlobal(
    'fetch',
    vi.fn(async (input: string, init?: RequestInit) => {
      const method = init?.method ?? 'GET'
      // O AuthLayout busca o nome da barbearia (GET /api/barbearia); só contamos
      // os POSTs de redefinição.
      if (method === 'GET') {
        return new Response(JSON.stringify({ id: 't1', nome: 'Barbearia Teste', horarios: [] }), { headers: { 'Content-Type': 'application/json' } })
      }
      chamadas.push({ url: String(input), body: JSON.parse(String(init?.body ?? '{}')) })
      const body =
        status === 200
          ? { message: 'Senha redefinida. Você já pode entrar com a nova senha.' }
          : { message: 'Link inválido ou expirado. Solicite um novo.', errors: { email: ['Link inválido ou expirado. Solicite um novo.'] } }
      return new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } })
    }),
  )
}

function renderPage(query: string) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  return render(
    <QueryClientProvider client={qc}>
      <MemoryRouter initialEntries={[`/redefinir-senha${query}`]}>
        <ResetPasswordPage />
      </MemoryRouter>
    </QueryClientProvider>,
  )
}

describe('ResetPasswordPage', () => {
  afterEach(() => vi.unstubAllGlobals())

  it('link sem token/email mostra estado de link inválido e não pede senha', () => {
    stubFetch()
    renderPage('')
    expect(screen.getByText(/link inválido ou incompleto/i)).toBeInTheDocument()
    expect(screen.queryByLabelText('Nova senha')).toBeNull()
  })

  it('recusa e não envia quando as senhas não coincidem', async () => {
    stubFetch()
    const user = userEvent.setup()
    renderPage('?token=tok&email=a%40b.com&tipo=cliente')

    await user.type(screen.getByLabelText('Nova senha'), 'senhaNova123')
    await user.type(screen.getByLabelText('Confirmar nova senha'), 'diferente123')
    await user.click(screen.getByRole('button', { name: 'Redefinir senha' }))

    expect(await screen.findByText('As senhas não coincidem.')).toBeInTheDocument()
    expect(chamadas).toHaveLength(0)
  })

  it('recusa senha curta sem chamar a API', async () => {
    stubFetch()
    const user = userEvent.setup()
    renderPage('?token=tok&email=a%40b.com&tipo=cliente')

    await user.type(screen.getByLabelText('Nova senha'), 'curta')
    await user.type(screen.getByLabelText('Confirmar nova senha'), 'curta')
    await user.click(screen.getByRole('button', { name: 'Redefinir senha' }))

    expect(await screen.findByText(/ao menos 8 caracteres/i)).toBeInTheDocument()
    expect(chamadas).toHaveLength(0)
  })

  it('cliente: envia token/email/senha ao endpoint do cliente e confirma', async () => {
    stubFetch(200)
    const user = userEvent.setup()
    renderPage('?token=tok123&email=a%40b.com&tipo=cliente')

    await user.type(screen.getByLabelText('Nova senha'), 'senhaNova123')
    await user.type(screen.getByLabelText('Confirmar nova senha'), 'senhaNova123')
    await user.click(screen.getByRole('button', { name: 'Redefinir senha' }))

    expect(await screen.findByText(/senha redefinida com sucesso/i)).toBeInTheDocument()
    expect(chamadas).toHaveLength(1)
    expect(chamadas[0].url).toContain('/api/auth/cliente/password/reset')
    expect(chamadas[0].body).toEqual({ email: 'a@b.com', token: 'tok123', password: 'senhaNova123' })
  })

  it('admin (tipo=admin): usa o endpoint do painel', async () => {
    stubFetch(200)
    const user = userEvent.setup()
    renderPage('?token=tok123&email=dono%40b.com&tipo=admin')

    await user.type(screen.getByLabelText('Nova senha'), 'senhaNova123')
    await user.type(screen.getByLabelText('Confirmar nova senha'), 'senhaNova123')
    await user.click(screen.getByRole('button', { name: 'Redefinir senha' }))

    expect(await screen.findByText(/senha redefinida com sucesso/i)).toBeInTheDocument()
    expect(chamadas[0].url).toContain('/api/auth/password/reset')
    expect(chamadas[0].url).not.toContain('/cliente/')
  })

  it('mostra a força da senha enquanto digita e recusa senha sem número', async () => {
    stubFetch()
    const user = userEvent.setup()
    renderPage('?token=tok&email=a%40b.com&tipo=admin')

    await user.type(screen.getByLabelText('Nova senha'), 'abc')
    expect(screen.getByText('Fraca')).toBeInTheDocument()
    expect(screen.getByRole('list', { name: 'Requisitos da senha' })).toBeInTheDocument()

    await user.clear(screen.getByLabelText('Nova senha'))
    await user.type(screen.getByLabelText('Nova senha'), 'somenteletras')
    await user.type(screen.getByLabelText('Confirmar nova senha'), 'somenteletras')
    await user.click(screen.getByRole('button', { name: 'Redefinir senha' }))
    expect(await screen.findByText('Use letras e números na senha.')).toBeInTheDocument()
    expect(chamadas).toHaveLength(0)

    await user.clear(screen.getByLabelText('Nova senha'))
    await user.type(screen.getByLabelText('Nova senha'), 'Senha#Forte2026')
    expect(screen.getByText('Forte')).toBeInTheDocument()
  })

  it('link recusado pelo backend oferece pedir um novo', async () => {
    stubFetch(422)
    const user = userEvent.setup()
    renderPage('?token=velho&email=dono%40b.com&tipo=admin')

    await user.type(screen.getByLabelText('Nova senha'), 'senhaNova123')
    await user.type(screen.getByLabelText('Confirmar nova senha'), 'senhaNova123')
    await user.click(screen.getByRole('button', { name: 'Redefinir senha' }))

    expect(await screen.findByRole('button', { name: 'Pedir novo link' })).toBeInTheDocument()
    expect(screen.queryByLabelText('Nova senha')).toBeNull()
  })

  it('erro do backend (token inválido) mostra a mensagem e não confirma', async () => {
    stubFetch(422)
    const user = userEvent.setup()
    renderPage('?token=ruim&email=a%40b.com&tipo=cliente')

    await user.type(screen.getByLabelText('Nova senha'), 'senhaNova123')
    await user.type(screen.getByLabelText('Confirmar nova senha'), 'senhaNova123')
    await user.click(screen.getByRole('button', { name: 'Redefinir senha' }))

    expect(await screen.findByText(/link inválido ou expirado/i)).toBeInTheDocument()
    expect(screen.queryByText(/senha redefinida com sucesso/i)).toBeNull()
  })
})
