import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { ProdutoDialog } from './ProdutoDialog'
import type { Produto } from '@/types/domain'

const produto: Produto = { id: 'p1', nome: 'Pomada', categoria: 'revenda', quantidade: 10, minimo: 3, custo: 12.5, venda: 29.9 }

let escritas: Array<{ method: string; url: string; body: Record<string, unknown> }> = []

function stubFetch() {
  vi.stubGlobal(
    'fetch',
    vi.fn(async (input: string, init?: RequestInit) => {
      const method = init?.method ?? 'GET'
      if (method !== 'GET') escritas.push({ method, url: String(input), body: JSON.parse(String(init?.body ?? '{}')) })
      return new Response(JSON.stringify({ id: 'p9' }), { headers: { 'Content-Type': 'application/json' } })
    }),
  )
}

function renderDialog(p: Produto | null) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } })
  return render(
    <QueryClientProvider client={qc}>
      <ProdutoDialog open onOpenChange={() => {}} produto={p} />
    </QueryClientProvider>,
  )
}

describe('ProdutoDialog', () => {
  beforeEach(() => {
    escritas = []
    stubFetch()
  })
  afterEach(() => vi.unstubAllGlobals())

  it('exige nome ao criar', async () => {
    const user = userEvent.setup()
    renderDialog(null)

    await user.click(screen.getByRole('button', { name: 'Cadastrar' }))

    expect(await screen.findByText('Informe o nome do produto')).toBeInTheDocument()
    expect(escritas).toHaveLength(0)
  })

  it('cria produto via POST (venda em branco vira null)', async () => {
    const user = userEvent.setup()
    renderDialog(null)

    await user.type(screen.getByLabelText('Nome'), 'Óleo para Barba')
    const custo = screen.getByLabelText('Custo (R$)')
    await user.clear(custo)
    await user.type(custo, '15')
    await user.click(screen.getByRole('button', { name: 'Cadastrar' }))

    await waitFor(() => expect(escritas).toHaveLength(1))
    expect(escritas[0].method).toBe('POST')
    expect(escritas[0].url).toMatch(/\/api\/produtos$/)
    expect(escritas[0].body).toMatchObject({ nome: 'Óleo para Barba', categoria: 'revenda', custo: 15, venda: null })
  })

  it('edita produto via PATCH', async () => {
    const user = userEvent.setup()
    renderDialog(produto)

    const nome = screen.getByLabelText('Nome')
    await user.clear(nome)
    await user.type(nome, 'Pomada Matte')
    await user.click(screen.getByRole('button', { name: 'Salvar alterações' }))

    await waitFor(() => expect(escritas).toHaveLength(1))
    expect(escritas[0].method).toBe('PATCH')
    expect(escritas[0].url).toMatch(/\/api\/produtos\/p1$/)
    expect(escritas[0].body).toMatchObject({ nome: 'Pomada Matte', venda: 29.9 })
  })
})
