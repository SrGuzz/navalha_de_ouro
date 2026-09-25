import { afterEach, describe, expect, it, vi } from 'vitest'
import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { PlanoDialog } from './PlanoDialog'
import type { Servico } from '@/types/domain'

const base = { duracaoMin: 30, preco: 40, comissaoPct: 40, tipo: 'servico' as const }

let posts: Array<Record<string, unknown>> = []

function stubServicos(servicos: Servico[]) {
  posts = []
  vi.stubGlobal(
    'fetch',
    vi.fn(async (_input: string, init?: RequestInit) => {
      if ((init?.method ?? 'GET') === 'POST') {
        posts.push(JSON.parse(String(init?.body ?? '{}')))
        return new Response(JSON.stringify({ id: 'p9' }), { status: 201, headers: { 'Content-Type': 'application/json' } })
      }
      return new Response(JSON.stringify(servicos), { headers: { 'Content-Type': 'application/json' } })
    }),
  )
}

function renderDialog() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } })
  return render(
    <QueryClientProvider client={client}>
      <PlanoDialog open onOpenChange={() => {}} />
    </QueryClientProvider>,
  )
}

describe('PlanoDialog — só serviços "Incluído nos planos"', () => {
  afterEach(() => vi.unstubAllGlobals())

  it('adiciona um serviço elegível, ignorando não marcados e inativos', async () => {
    // O primeiro da lista NÃO é elegível: antes ele era escolhido por padrão.
    stubServicos([
      { ...base, id: 's2', nome: 'Barba', ativo: true, cobrePorAssinatura: false },
      { ...base, id: 's3', nome: 'Sobrancelha', ativo: false, cobrePorAssinatura: true },
      { ...base, id: 's1', nome: 'Corte', ativo: true, cobrePorAssinatura: true },
    ])
    const user = userEvent.setup()
    renderDialog()

    await user.type(screen.getAllByRole('textbox')[0], 'Plano Teste')
    await user.clear(screen.getByRole('spinbutton'))
    await user.type(screen.getByRole('spinbutton'), '99')
    await user.click(await screen.findByRole('button', { name: '+ Adicionar serviço' }))
    await user.click(screen.getByRole('button', { name: 'Salvar plano' }))

    await waitFor(() => expect(posts).toHaveLength(1))
    expect((posts[0].servicosIncluidos as Array<{ servicoId: string }>)[0].servicoId).toBe('s1')
  })

  it('quantidade inválida não salva e explica; "Ilimitado" envia ilimitado', async () => {
    stubServicos([{ ...base, id: 's1', nome: 'Corte', ativo: true, cobrePorAssinatura: true }])
    const user = userEvent.setup()
    renderDialog()

    await user.type(screen.getAllByRole('textbox')[0], 'Plano Teste')
    const [preco] = screen.getAllByRole('spinbutton')
    await user.clear(preco)
    await user.type(preco, '99')
    await user.click(await screen.findByRole('button', { name: '+ Adicionar serviço' }))

    const qtd = screen.getByRole('spinbutton', { name: 'Quantidade de usos por ciclo' })
    await user.clear(qtd)
    await user.type(qtd, '0')
    await user.click(screen.getByRole('button', { name: 'Salvar plano' }))

    expect(await screen.findByText('Use um número de 1 a 99 ou marque "Ilimitado".')).toBeInTheDocument()
    expect(posts).toHaveLength(0) // nada enviado com quantidade inválida

    await user.click(screen.getByRole('checkbox', { name: 'Ilimitado' }))
    await user.click(screen.getByRole('button', { name: 'Salvar plano' }))

    await waitFor(() => expect(posts).toHaveLength(1))
    expect((posts[0].servicosIncluidos as Array<{ quantidade: unknown }>)[0].quantidade).toBe('ilimitado')
  })

  it('sem serviço elegível, explica onde marcar em vez de oferecer "Adicionar"', async () => {
    stubServicos([{ ...base, id: 's2', nome: 'Barba', ativo: true, cobrePorAssinatura: false }])
    renderDialog()

    expect(await screen.findByText(/Nenhum serviço disponível para planos/)).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: '+ Adicionar serviço' })).not.toBeInTheDocument()
  })
})
