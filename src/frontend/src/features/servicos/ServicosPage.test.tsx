import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { ServicosPage } from './ServicosPage'
import type { Servico } from '@/types/domain'

const servicos: Servico[] = [
  { id: 's1', nome: 'Corte', duracaoMin: 30, preco: 45, comissaoPct: 40, tipo: 'servico', ativo: true, cobrePorAssinatura: true },
]

let deletes: string[] = []

function renderPage() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } })
  return render(
    <QueryClientProvider client={client}>
      <ServicosPage />
    </QueryClientProvider>,
  )
}

describe('ServicosPage — excluir serviço (exclusão lógica)', () => {
  beforeEach(() => {
    deletes = []
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: string, init?: RequestInit) => {
        if ((init?.method ?? 'GET') === 'DELETE') {
          deletes.push(input)
          return new Response(null, { status: 204 })
        }
        return new Response(JSON.stringify(servicos), { headers: { 'Content-Type': 'application/json' } })
      }),
    )
  })
  afterEach(() => vi.unstubAllGlobals())

  it('só exclui depois de confirmar no diálogo', async () => {
    const user = userEvent.setup()
    renderPage()

    await user.click(await screen.findByRole('button', { name: 'Excluir Corte' }))
    expect(screen.getByText('Excluir "Corte"?')).toBeInTheDocument()
    expect(deletes).toHaveLength(0) // abrir a confirmação não exclui nada

    await user.click(screen.getByRole('button', { name: 'Excluir serviço' }))
    await waitFor(() => expect(deletes).toHaveLength(1))
    expect(deletes[0]).toMatch(/\/api\/servicos\/s1$/) // independe do VITE_API_URL
  })

  it('"Voltar" fecha a confirmação sem excluir', async () => {
    const user = userEvent.setup()
    renderPage()

    await user.click(await screen.findByRole('button', { name: 'Excluir Corte' }))
    await user.click(screen.getByRole('button', { name: 'Voltar' }))

    expect(screen.queryByText('Excluir "Corte"?')).not.toBeInTheDocument()
    expect(deletes).toHaveLength(0)
  })
})
