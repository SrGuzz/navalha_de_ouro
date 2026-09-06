import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { render, screen } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { useAuthStore } from '@/store/auth-store'
import { SitePage } from './SitePage'

const cliente = {
  id: 'c1',
  nome: 'Thiago Prado',
  telefone: '(11) 98712-4432',
  clienteDesde: '2023-01-01',
  visitas: 3,
  faltas: 0,
  fidelidadeSelos: 2,
  creditos: 0,
}

function json(body: unknown) {
  return new Response(JSON.stringify(body), { headers: { 'Content-Type': 'application/json' } })
}

function renderPage() {
  vi.stubGlobal('fetch', vi.fn(async (input: string) => {
    const url = String(input)
    if (url.includes('/api/barbearia')) return json({ id: 't1', nome: 'Navalha de Ouro', endereco: '', horarios: [] })
    return json([])
  }))

  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  return render(
    <QueryClientProvider client={queryClient}>
      <MemoryRouter>
        <SitePage />
      </MemoryRouter>
    </QueryClientProvider>,
  )
}

describe('SitePage', () => {
  beforeEach(() => useAuthStore.setState({ clienteToken: null, cliente: null }))
  afterEach(() => vi.unstubAllGlobals())

  it('oferece entrada na conta somente para visitante', () => {
    renderPage()

    expect(screen.getByText('Já é cliente?')).toBeInTheDocument()
    expect(screen.getByText('Entrar na minha conta')).toBeInTheDocument()
  })

  it('não mostra convite de login quando o cliente já está autenticado', () => {
    useAuthStore.setState({ clienteToken: 'token', cliente })
    renderPage()

    expect(screen.getByRole('button', { name: /Minha conta/i })).toBeInTheDocument()
    expect(screen.queryByText('Já é cliente?')).toBeNull()
    expect(screen.queryByText('Entrar na minha conta')).toBeNull()
  })
})
