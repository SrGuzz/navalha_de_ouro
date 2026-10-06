import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { ServicoDialog } from './ServicoDialog'
import type { Servico } from '@/types/domain'

const servicoExistente: Servico = {
  id: 's1',
  nome: 'Corte Clássico',
  duracaoMin: 45,
  preco: 65,
  comissaoPct: 45,
  tipo: 'servico',
  ativo: true,
  cobrePorAssinatura: true,
}

let escritas: Array<{ method: string; url: string; body: Record<string, unknown> }> = []

function renderDialog(servico: Servico | null) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } })
  return render(
    <QueryClientProvider client={client}>
      <ServicoDialog open onOpenChange={() => {}} servico={servico} />
    </QueryClientProvider>,
  )
}

describe('ServicoDialog', () => {
  beforeEach(() => {
    escritas = []
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: string, init?: RequestInit) => {
        const method = init?.method ?? 'GET'
        if (method === 'GET') {
          return new Response(JSON.stringify([]), { headers: { 'Content-Type': 'application/json' } })
        }
        escritas.push({ method, url: input, body: JSON.parse(String(init?.body ?? '{}')) })
        return new Response(JSON.stringify({ id: 's9' }), { headers: { 'Content-Type': 'application/json' } })
      }),
    )
  })

  afterEach(() => vi.unstubAllGlobals())

  it('preenche o formulário com o serviço em edição', () => {
    renderDialog(servicoExistente)

    expect(screen.getByRole('heading', { name: 'Editar serviço' })).toBeInTheDocument()
    expect(screen.getByLabelText('Nome')).toHaveValue('Corte Clássico')
    expect(screen.getByLabelText('Duração (min)')).toHaveValue(45)
    expect(screen.getByLabelText('Preço (R$)')).toHaveValue(65)
    expect(screen.getByLabelText('Comissão %')).toHaveValue(45)
    expect(screen.getByRole('switch', { name: 'Incluído nos planos de assinatura' })).toBeChecked()
  })

  it('envia PATCH com os campos editados', async () => {
    const user = userEvent.setup()
    renderDialog(servicoExistente)

    await user.clear(screen.getByLabelText('Preço (R$)'))
    await user.type(screen.getByLabelText('Preço (R$)'), '85')
    await user.click(screen.getByRole('button', { name: 'Salvar alterações' }))

    await waitFor(() => expect(escritas).toHaveLength(1))
    expect(escritas[0].method).toBe('PATCH')
    expect(escritas[0].url).toMatch(/\/api\/servicos\/s1$/)
    expect(escritas[0].body).toMatchObject({ nome: 'Corte Clássico', preco: 85, comissaoPct: 45 })
  })

  it('não manda ativo no PATCH — quem controla é o switch do card', async () => {
    const user = userEvent.setup()
    renderDialog(servicoExistente)

    await user.click(screen.getByRole('button', { name: 'Salvar alterações' }))

    await waitFor(() => expect(escritas).toHaveLength(1))
    expect(escritas[0].body).not.toHaveProperty('ativo')
  })

  it('alterna a cobertura por assinatura', async () => {
    const user = userEvent.setup()
    renderDialog(servicoExistente)

    await user.click(screen.getByRole('switch', { name: 'Incluído nos planos de assinatura' }))
    await user.click(screen.getByRole('button', { name: 'Salvar alterações' }))

    await waitFor(() => expect(escritas).toHaveLength(1))
    expect(escritas[0].body).toMatchObject({ cobrePorAssinatura: false })
  })

  // O diálogo antigo tinha schema mas não renderizava erro nenhum: submeter
  // inválido não fazia nada e não explicava por quê.
  it('mostra o erro de nome em vez de falhar em silêncio', async () => {
    const user = userEvent.setup()
    renderDialog(null)

    await user.click(screen.getByRole('button', { name: 'Adicionar' }))

    expect(await screen.findByText('Informe o nome do serviço')).toBeInTheDocument()
    expect(escritas).toHaveLength(0)
  })

  it('mostra o erro de duração fora da faixa', async () => {
    const user = userEvent.setup()
    renderDialog(null)

    await user.type(screen.getByLabelText('Nome'), 'Corte Rápido')
    await user.clear(screen.getByLabelText('Duração (min)'))
    await user.type(screen.getByLabelText('Duração (min)'), '2')
    await user.click(screen.getByRole('button', { name: 'Adicionar' }))

    expect(await screen.findByText('Duração mínima de 5 min')).toBeInTheDocument()
    expect(escritas).toHaveLength(0)
  })

  it('mostra o erro de comissão acima de 100%', async () => {
    const user = userEvent.setup()
    renderDialog(null)

    await user.type(screen.getByLabelText('Nome'), 'Corte Rápido')
    await user.clear(screen.getByLabelText('Comissão %'))
    await user.type(screen.getByLabelText('Comissão %'), '300')
    await user.click(screen.getByRole('button', { name: 'Adicionar' }))

    expect(await screen.findByText('Máximo 100%')).toBeInTheDocument()
    expect(escritas).toHaveLength(0)
  })

  it('cria com ativo=true', async () => {
    const user = userEvent.setup()
    renderDialog(null)

    await user.type(screen.getByLabelText('Nome'), 'Corte Rápido')
    await user.click(screen.getByRole('button', { name: 'Adicionar' }))

    await waitFor(() => expect(escritas).toHaveLength(1))
    expect(escritas[0].method).toBe('POST')
    expect(escritas[0].body).toMatchObject({ nome: 'Corte Rápido', ativo: true, tipo: 'servico' })
  })

  it('marca se o serviço conta selo de fidelidade (padrão: conta)', async () => {
    const user = userEvent.setup()
    renderDialog({ ...servicoExistente, contaFidelidade: true })

    const interruptor = screen.getByRole('switch', { name: 'Conta selo de fidelidade' })
    expect(interruptor).toBeChecked()
    await user.click(interruptor)
    await user.click(screen.getByRole('button', { name: 'Salvar alterações' }))

    await waitFor(() => expect(escritas).toHaveLength(1))
    expect(escritas[0].body).toMatchObject({ contaFidelidade: false })
  })

  it('serviço que não conta selo abre com a opção desligada', () => {
    renderDialog({ ...servicoExistente, contaFidelidade: false })
    expect(screen.getByRole('switch', { name: 'Conta selo de fidelidade' })).not.toBeChecked()
  })
})
