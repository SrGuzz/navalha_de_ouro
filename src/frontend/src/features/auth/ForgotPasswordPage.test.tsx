import { afterEach, describe, expect, it, vi } from 'vitest'
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router-dom'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { ForgotPasswordPage } from './ForgotPasswordPage'

let chamadas: Array<{ url: string; body: Record<string, unknown> }> = []

function stubFetch(status = 200) {
  chamadas = []
  vi.stubGlobal(
    'fetch',
    vi.fn(async (input: string, init?: RequestInit) => {
      const method = init?.method ?? 'GET'
      // O AuthLayout busca o nome da barbearia (GET /api/barbearia); só contamos
      // os POSTs de recuperação de senha.
      if (method === 'GET') {
        return new Response(JSON.stringify({ id: 't1', nome: 'Barbearia Teste', horarios: [] }), { headers: { 'Content-Type': 'application/json' } })
      }
      chamadas.push({ url: String(input), body: JSON.parse(String(init?.body ?? '{}')) })
      const body = status === 200 ? { message: 'Se existe uma conta com esse e-mail, enviamos um link para redefinir a senha.' } : { message: 'Muitas tentativas.' }
      return new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } })
    }),
  )
}

function renderPage(tipo: 'cliente' | 'admin') {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  return render(
    <QueryClientProvider client={qc}>
      <MemoryRouter>
        <ForgotPasswordPage tipo={tipo} />
      </MemoryRouter>
    </QueryClientProvider>,
  )
}

describe('ForgotPasswordPage', () => {
  afterEach(() => vi.unstubAllGlobals())

  it('cliente: envia o e-mail para o endpoint do cliente e mostra confirmação genérica', async () => {
    stubFetch(200)
    const user = userEvent.setup()
    renderPage('cliente')

    await user.type(screen.getByLabelText('E-mail'), 'thiago@ex.com')
    await user.click(screen.getByRole('button', { name: 'Enviar link de redefinição' }))

    expect(await screen.findByText(/enviamos um link para redefinir a senha/i)).toBeInTheDocument()
    expect(chamadas).toHaveLength(1)
    expect(chamadas[0].url).toContain('/api/auth/cliente/password/forgot')
    expect(chamadas[0].body).toEqual({ email: 'thiago@ex.com' })
  })

  it('admin: usa o endpoint do painel', async () => {
    stubFetch(200)
    const user = userEvent.setup()
    renderPage('admin')

    await user.type(screen.getByLabelText('E-mail'), 'dono@ex.com')
    await user.click(screen.getByRole('button', { name: 'Enviar link de redefinição' }))

    expect(await screen.findByText(/enviamos um link para redefinir a senha/i)).toBeInTheDocument()
    expect(chamadas[0].url).toContain('/api/auth/password/forgot')
    expect(chamadas[0].url).not.toContain('/cliente/')
  })

  it('em erro (ex.: 429) mostra mensagem e não troca para o estado de sucesso', async () => {
    stubFetch(429)
    const user = userEvent.setup()
    renderPage('cliente')

    await user.type(screen.getByLabelText('E-mail'), 'thiago@ex.com')
    await user.click(screen.getByRole('button', { name: 'Enviar link de redefinição' }))

    expect(await screen.findByText(/muitas tentativas/i)).toBeInTheDocument()
    expect(screen.queryByText(/enviamos um link/i)).toBeNull()
  })
})
