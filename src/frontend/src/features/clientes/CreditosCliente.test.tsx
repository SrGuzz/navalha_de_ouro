import { afterEach, describe, expect, it, vi } from 'vitest'
import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import type { Cliente } from '@/types/domain'
import { CreditosCliente } from './CreditosCliente'

const cliente = { id: 'c1', nome: 'Ana', creditos: 20 } as Cliente

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } })
}

let posts: unknown[] = []

function renderCreditos() {
  posts = []
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string, init?: RequestInit) => {
      if (init?.method === 'POST') {
        posts.push(JSON.parse(String(init.body)))
        return json({ ...cliente, creditos: 50 })
      }
      if (String(url).endsWith('/api/clientes/c1/creditos')) {
        return json([{ operacao: 'adicionar', valor: 10, saldo: 20, motivo: 'Cortesia', por: 'Dono', em: '2026-10-20T12:00:00Z' }])
      }
      return json({})
    }),
  )
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } })
  return render(
    <QueryClientProvider client={qc}>
      <CreditosCliente cliente={cliente} />
    </QueryClientProvider>,
  )
}

afterEach(() => vi.unstubAllGlobals())

describe('CreditosCliente', () => {
  it('adiciona crédito com motivo e mostra o histórico', async () => {
    const user = userEvent.setup()
    renderCreditos()

    await user.click(screen.getByRole('button', { name: 'Ajustar créditos' }))
    const dialogo = await screen.findByRole('dialog')
    expect(await within(dialogo).findByText('Cortesia')).toBeInTheDocument()

    const salvar = within(dialogo).getByRole('button', { name: 'Adicionar crédito' })
    await user.type(within(dialogo).getByLabelText('Valor (R$)'), '30,00')
    expect(within(dialogo).getByText(/Saldo depois do ajuste: R\$\s50,00/)).toBeInTheDocument()
    expect(salvar).toBeDisabled()
    await user.type(within(dialogo).getByLabelText('Motivo (fica no histórico)'), 'Pagamento antecipado')
    await user.click(salvar)

    await waitFor(() => expect(posts).toEqual([{ operacao: 'adicionar', valor: 30, motivo: 'Pagamento antecipado' }]))
  })

  it('não deixa remover mais que o saldo', async () => {
    const user = userEvent.setup()
    renderCreditos()

    await user.click(screen.getByRole('button', { name: 'Ajustar créditos' }))
    const dialogo = await screen.findByRole('dialog')
    await user.click(within(dialogo).getByRole('radio', { name: /Remover/ }))
    await user.type(within(dialogo).getByLabelText('Valor (R$)'), '25')
    await user.type(within(dialogo).getByLabelText('Motivo (fica no histórico)'), 'Correção de saldo')

    expect(within(dialogo).getByText('O saldo não pode ficar negativo.')).toBeInTheDocument()
    expect(within(dialogo).getByRole('button', { name: 'Remover crédito' })).toBeDisabled()
  })
})
