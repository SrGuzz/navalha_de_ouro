import { afterEach, describe, expect, it, vi } from 'vitest'
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router-dom'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { ApiError } from '@/lib/http'
import { EntrarBarbeariaPage } from './EntrarBarbeariaPage'

const api = vi.hoisted(() => ({
  buscarBarbearia: vi.fn(),
  lembrarAcesso: vi.fn(async () => ({ message: 'Se esse e-mail tiver acesso a alguma barbearia, enviamos o link do painel para ele.' })),
}))
vi.mock('./api', () => api)

function renderPage() {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  return render(
    <QueryClientProvider client={qc}>
      <MemoryRouter>
        <EntrarBarbeariaPage />
      </MemoryRouter>
    </QueryClientProvider>,
  )
}

describe('EntrarBarbeariaPage', () => {
  afterEach(() => vi.clearAllMocks())

  it('leva ao login do painel no endereço da barbearia (aceita o endereço colado)', async () => {
    const assign = vi.fn()
    vi.stubGlobal('location', { ...window.location, assign })
    api.buscarBarbearia.mockResolvedValueOnce({ nome: 'Barbearia do Wes', loginUrl: 'https://wes.exemplo.com/admin/login' })
    const user = userEvent.setup()
    renderPage()

    await user.type(screen.getByLabelText('Endereço da barbearia'), 'https://wes.exemplo.com/')
    await user.click(screen.getByRole('button', { name: 'Ir para o painel' }))

    expect(api.buscarBarbearia).toHaveBeenCalledWith('wes')
    expect(assign).toHaveBeenCalledWith('https://wes.exemplo.com/admin/login')
    vi.unstubAllGlobals()
  })

  it('avisa quando o endereço não existe', async () => {
    api.buscarBarbearia.mockRejectedValueOnce(new ApiError(404, 'x'))
    const user = userEvent.setup()
    renderPage()

    await user.type(screen.getByLabelText('Endereço da barbearia'), 'nao-existe')
    await user.click(screen.getByRole('button', { name: 'Ir para o painel' }))

    expect(await screen.findByText(/Não encontramos uma barbearia com esse endereço/)).toBeInTheDocument()
  })

  it('envia o lembrete do endereço por e-mail', async () => {
    const user = userEvent.setup()
    renderPage()

    await user.click(screen.getByRole('button', { name: 'Receber por e-mail' }))
    await user.type(screen.getByLabelText('E-mail'), 'dono@x.com')
    await user.click(screen.getByRole('button', { name: 'Enviar link do painel' }))

    expect(api.lembrarAcesso).toHaveBeenCalledWith('dono@x.com')
    expect(await screen.findByText(/enviamos o link do painel/)).toBeInTheDocument()
  })
})
