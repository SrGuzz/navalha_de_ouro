import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import type { Despesa } from './api'
import { DespesaDialog } from './DespesaDialog'

let escritas: { method: string; url: string; body: Record<string, unknown> }[] = []

beforeAll(() => {
  // O Select do Radix usa estas APIs do navegador, que o jsdom não tem.
  Element.prototype.hasPointerCapture ??= () => false
  Element.prototype.releasePointerCapture ??= () => {}
  Element.prototype.scrollIntoView ??= () => {}
})

function abrir(despesa: Despesa | null) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } })
  render(
    <QueryClientProvider client={qc}>
      <DespesaDialog open onOpenChange={() => {}} despesa={despesa} diaPadrao="2026-10-15" />
    </QueryClientProvider>,
  )
  return userEvent.setup()
}

describe('DespesaDialog', () => {
  beforeEach(() => {
    escritas = []
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: string, init?: RequestInit) => {
        const method = init?.method ?? 'GET'
        if (method !== 'GET') escritas.push({ method, url: String(input), body: JSON.parse(String(init?.body ?? '{}')) })
        return new Response(JSON.stringify({ id: 'd9' }), { headers: { 'Content-Type': 'application/json' } })
      }),
    )
  })
  afterEach(() => vi.unstubAllGlobals())

  it('pede descrição, categoria e valor antes de lançar', async () => {
    const user = abrir(null)
    await user.click(screen.getByRole('button', { name: 'Lançar despesa' }))

    expect(await screen.findByText('Descreva a despesa')).toBeInTheDocument()
    expect(screen.getByText('Escolha a categoria')).toBeInTheDocument()
    expect(screen.getByText('Informe um valor maior que zero')).toBeInTheDocument()
    expect(escritas).toHaveLength(0)
  })

  it('lança com valor em reais e pode guardar como fixa', async () => {
    const user = abrir(null)
    await user.type(screen.getByLabelText('Descrição'), 'Conta de luz')
    await user.click(screen.getByLabelText('Categoria'))
    await user.click(await screen.findByRole('option', { name: 'Água, luz e internet' }))
    await user.type(screen.getByLabelText('Valor (R$)'), '1.320,50')
    await user.click(screen.getByLabelText('Já está paga'))
    await user.click(screen.getByLabelText('Repetir todo mês'))
    await user.click(screen.getByRole('button', { name: 'Lançar despesa' }))

    await waitFor(() => expect(escritas).toHaveLength(1))
    expect(escritas[0]).toMatchObject({ method: 'POST' })
    expect(escritas[0].url).toMatch(/\/api\/despesas$/)
    expect(escritas[0].body).toEqual({
      descricao: 'Conta de luz', categoria: 'contas', valor: 1320.5, data: '2026-10-15', forma: null, paga: false, observacao: null, repetirTodoMes: true,
    })
  })

  it('edita sem a opção de repetir', async () => {
    const user = abrir({ id: 'd4', data: '2026-10-03', descricao: 'Luz', categoria: 'contas', valor: 820, forma: 'pix', paga: true, situacao: 'paga', observacao: null, fixaId: null })
    expect(screen.queryByLabelText('Repetir todo mês')).toBeNull()

    const valor = screen.getByLabelText('Valor (R$)')
    await user.clear(valor)
    await user.type(valor, '835,9')
    await user.click(screen.getByRole('button', { name: 'Salvar' }))

    await waitFor(() => expect(escritas).toHaveLength(1))
    expect(escritas[0].method).toBe('PATCH')
    expect(escritas[0].url).toMatch(/\/api\/despesas\/d4$/)
    expect(escritas[0].body).toMatchObject({ valor: 835.9, forma: 'pix', data: '2026-10-03' })
    expect(escritas[0].body).not.toHaveProperty('repetirTodoMes')
  })
})
