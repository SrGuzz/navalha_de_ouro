import { seedAuthState } from '@/test/auth-fixture'
import { useRef, useState } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import type { PlanoAssinatura } from '@/types/domain'
import type { PlanoNaRede } from '@/features/rede/plano-rede-api'
import { PlanoRedeDialog } from './PlanoRedeDialog'

vi.mock('sonner', () => ({ toast: { success: vi.fn(), error: vi.fn() } }))

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  })
}

const plano: PlanoAssinatura = {
  id: 'p1',
  nome: 'Clube Ouro',
  precoMensal: 99,
  ciclo: 'mensal',
  servicosIncluidos: [
    { servicoId: 'so1', servicoNome: 'Corte', quantidade: 4 },
    { servicoId: 'so2', servicoNome: 'Barba', quantidade: 'ilimitado' },
  ],
  assinantesAtivos: 3,
}

// Os serviços da unidade têm os MESMOS nomes dos da origem: nada pode vir marcado por isso.
const semMapeamento: PlanoNaRede = {
  rede: { id: 'r1', nome: 'Rede Ouro' },
  servicosDoPlano: [
    { id: 'so1', nome: 'Corte' },
    { id: 'so2', nome: 'Barba' },
  ],
  unidades: [
    {
      id: 'u2',
      nome: 'Unidade Norte',
      servicos: [
        { id: 'l1', nome: 'Corte', duracaoMin: 40, ativo: true },
        { id: 'l2', nome: 'Corte infantil', duracaoMin: 30, ativo: true },
        { id: 'l3', nome: 'Barba', duracaoMin: 20, ativo: true },
        { id: 'l4', nome: 'Luzes', duracaoMin: 90, ativo: false },
      ],
      vinculosAtivos: 0,
    },
  ],
  mapeamentos: [],
}

type Rota = (init?: RequestInit) => Response | Promise<Response>
let rotas: Record<string, Rota>
let fetchMock: ReturnType<typeof vi.fn>

function puts() {
  return fetchMock.mock.calls
    .filter(([url, init]) => String(url).endsWith('/api/planos/p1/rede') && init?.method === 'PUT')
    .map(([, init]) => JSON.parse(String(init?.body)))
}

function renderizar(onOpenChange = vi.fn(), planoExibido = plano) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  render(
    <QueryClientProvider client={qc}>
      <PlanoRedeDialog open onOpenChange={onOpenChange} plano={planoExibido} returnFocusRef={{ current: null }} />
    </QueryClientProvider>,
  )
  return onOpenChange
}

function AcionadorComDialog() {
  const [open, setOpen] = useState(false)
  const returnFocusRef = useRef<HTMLButtonElement>(null)
  return (
    <>
      <button ref={returnFocusRef} type="button" onClick={() => setOpen(true)}>Unidades da rede</button>
      <PlanoRedeDialog open={open} onOpenChange={setOpen} plano={plano} returnFocusRef={returnFocusRef} />
    </>
  )
}

describe('PlanoRedeDialog (dono da origem)', () => {
  beforeEach(() => {
    seedAuthState({
      adminToken: 'token-dono',
      admin: { id: 1, nome: 'Dono', email: 'd@x.com', perfil: 'dono' },
    })
    rotas = {
      'GET /api/planos/p1/rede': () => json(semMapeamento),
      'PUT /api/planos/p1/rede': (init) =>
        json({
          ...semMapeamento,
          mapeamentos: JSON.parse(String(init?.body)).mapeamentos,
        }),
    }
    fetchMock = vi.fn(async (input: string, init?: RequestInit) => {
      const caminho = new URL(String(input), 'http://localhost').pathname
      const rota = rotas[`${init?.method ?? 'GET'} ${caminho}`]
      return rota ? rota(init) : json({ message: 'Não encontrado' }, 404)
    })
    vi.stubGlobal('fetch', fetchMock)
  })

  it('devolve o foco ao botão acionador ao fechar por Escape', async () => {
    const user = userEvent.setup()
    render(
      <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
        <AcionadorComDialog />
      </QueryClientProvider>,
    )
    const acionador = screen.getByRole('button', { name: 'Unidades da rede' })

    await user.click(acionador)
    expect(await screen.findByRole('dialog')).toBeInTheDocument()
    await user.keyboard('{Escape}')

    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
    await waitFor(() => expect(acionador).toHaveFocus())
  })

  it('devolve o foco ao acionador ao cancelar e ao salvar', async () => {
    const user = userEvent.setup()
    render(
      <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
        <AcionadorComDialog />
      </QueryClientProvider>,
    )
    const acionador = screen.getByRole('button', { name: 'Unidades da rede' })

    await user.click(acionador)
    expect(await screen.findByRole('region', { name: 'Unidade Unidade Norte' })).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Cancelar' }))
    await waitFor(() => expect(acionador).toHaveFocus())

    await user.click(acionador)
    const unidade = await screen.findByRole('region', { name: 'Unidade Unidade Norte' })
    await user.click(within(unidade).getAllByRole('button', { name: /Corte/ })[0])
    await user.click(screen.getByRole('button', { name: 'Salvar unidades' }))
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
    await waitFor(() => expect(acionador).toHaveFocus())
  })

  afterEach(() => {
    vi.unstubAllGlobals()
    seedAuthState({ adminToken: null, admin: null })
  })

  it('explica restrição de profissionais e preserva ligação legada sem permitir novas', async () => {
    rotas['GET /api/planos/p1/rede'] = () =>
      json({
        ...semMapeamento,
        mapeamentos: [{ unidadeId: 'u2', servicoOrigemId: 'so1', servicoLocalId: 'l1' }],
      })
    renderizar(vi.fn(), {
      ...plano,
      servicosIncluidos: plano.servicosIncluidos.map((item) =>
        item.servicoId === 'so1'
          ? {
              ...item,
              professionalRule: {
                mode: 'selected',
                barberIds: ['b1'],
                groups: [],
              },
            }
          : item,
      ),
    })
    expect(await screen.findByText(/Benefícios com regras de profissionais não podem ser usados/)).toBeInTheDocument()
    const unidade = screen.getByRole('region', {
      name: 'Unidade Unidade Norte',
    })
    const [legado, novo] = within(unidade).getAllByRole('button', {
      name: /Corte/,
    })
    expect(legado).toHaveAttribute('aria-pressed', 'true')
    expect(legado).toBeEnabled()
    expect(novo).toBeDisabled()
  })

  it('não deduz nada pelo nome: tudo começa desmarcado e o PUT leva exatamente o que o dono escolheu', async () => {
    const user = userEvent.setup()
    const fechar = renderizar()
    const unidade = await screen.findByRole('region', {
      name: 'Unidade Unidade Norte',
    })

    for (const botao of within(unidade).getAllByRole('button')) expect(botao).toHaveAttribute('aria-pressed', 'false')
    // Serviço inativo não é oferecido para um novo mapeamento.
    expect(within(unidade).queryByText(/Luzes/)).not.toBeInTheDocument()

    const [corteParaCorte, corteParaInfantil] = within(unidade).getAllByRole('button', { name: /Corte/ })
    await user.click(corteParaCorte)
    await user.click(corteParaInfantil)
    // Já usado pelo "Corte" do plano: não pode ir também para a "Barba".
    const opcoesDaBarba = within(unidade).getAllByRole('button', {
      name: /Corte · 40 min/,
    })
    expect(opcoesDaBarba[1]).toBeDisabled()
    await user.click(within(unidade).getAllByRole('button', { name: /Barba · 20 min/ })[1])
    await user.click(screen.getByRole('button', { name: 'Salvar unidades' }))

    await waitFor(() => expect(puts()).toHaveLength(1))
    expect(puts()[0]).toEqual({
      mapeamentos: [
        { unidadeId: 'u2', servicoOrigemId: 'so1', servicoLocalId: 'l1' },
        { unidadeId: 'u2', servicoOrigemId: 'so1', servicoLocalId: 'l2' },
        { unidadeId: 'u2', servicoOrigemId: 'so2', servicoLocalId: 'l3' },
      ],
    })
    await waitFor(() => expect(fechar).toHaveBeenCalledWith(false))
  })

  it('desmarcar tudo de unidade visível com vínculos avisa impacto global, inclusive ligações ocultas', async () => {
    rotas['GET /api/planos/p1/rede'] = () =>
      json({
        ...semMapeamento,
        unidades: [{ ...semMapeamento.unidades[0], vinculosAtivos: 2 }],
        mapeamentos: [{ unidadeId: 'u2', servicoOrigemId: 'so1', servicoLocalId: 'l1' }],
      })
    const user = userEvent.setup()
    renderizar()
    const unidade = await screen.findByRole('region', {
      name: 'Unidade Unidade Norte',
    })
    expect(within(unidade).getByText(/2 cliente\(s\) vinculado\(s\)/)).toBeInTheDocument()

    await user.click(within(unidade).getAllByRole('button', { name: /Corte · 40 min/ })[0])
    await user.click(screen.getByRole('button', { name: 'Salvar unidades' }))

    expect(await screen.findByText('Confirmar o que sai do plano?')).toBeInTheDocument()
    const perdas = screen.getByRole('list', { name: 'O que será retirado' })
    expect(within(perdas).getAllByRole('listitem')[0]).toHaveTextContent(
      'O plano deixa de valer em todas as unidades da rede, inclusive ligações antigas que não aparecem aqui.',
    )
    expect(perdas).toHaveTextContent('Unidade Norte: serviços retirados com 2 cliente(s) vinculado(s)')
    expect(
      screen.getByText(/Os vínculos continuam, horários já reservados são mantidos e não há ressarcimento automático/),
    ).toBeInTheDocument()
    expect(puts()).toHaveLength(0)

    await user.click(screen.getByRole('button', { name: 'Retirar mesmo assim' }))
    await waitFor(() => expect(puts()).toEqual([{ mapeamentos: [] }]))
  })

  it('recusa do servidor (unidade fora da rede, serviço inativo…) aparece no diálogo', async () => {
    rotas['PUT /api/planos/p1/rede'] = () =>
      json(
        {
          message: 'x',
          errors: {
            mapeamentos: ['A unidade escolhida não faz parte desta rede.'],
          },
        },
        422,
      )
    const user = userEvent.setup()
    const fechar = renderizar()
    const unidade = await screen.findByRole('region', {
      name: 'Unidade Unidade Norte',
    })
    await user.click(within(unidade).getAllByRole('button', { name: /Corte · 40 min/ })[0])
    await user.click(screen.getByRole('button', { name: 'Salvar unidades' }))

    expect(await screen.findByRole('alert')).toHaveTextContent('A unidade escolhida não faz parte desta rede.')
    expect(fechar).not.toHaveBeenCalledWith(false)
  })

  it('barbearia fora de rede: explica e não deixa salvar', async () => {
    rotas['GET /api/planos/p1/rede'] = () => json({ rede: null, servicosDoPlano: [], unidades: [], mapeamentos: [] })
    renderizar()
    expect(await screen.findByText('Esta barbearia não faz parte de uma rede.')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Salvar unidades' })).toBeDisabled()
  })

  it.each(['excluido', 'inativo', 'fora-do-plano'])(
    'mostra e retira ligação %s sem reenviar o órfão, com confirmação e número de clientes',
    async (caso) => {
      const dados = structuredClone(semMapeamento)
      dados.unidades[0].vinculosAtivos = 3
      dados.mapeamentos = [
        {
          unidadeId: 'u2',
          servicoOrigemId: caso === 'fora-do-plano' ? 'antigo' : 'so1',
          servicoLocalId: caso === 'excluido' ? 'excluido' : caso === 'inativo' ? 'l4' : 'l1',
        },
      ]
      rotas['GET /api/planos/p1/rede'] = () => json(dados)
      const user = userEvent.setup()
      renderizar()

      expect(await screen.findByRole('region', { name: 'Ligações indisponíveis' })).toBeInTheDocument()
      await user.click(screen.getByRole('button', { name: 'Salvar unidades' }))
      expect(await screen.findByRole('list', { name: 'O que será retirado' })).toHaveTextContent(
        '3 cliente(s) vinculado(s)',
      )
      expect(puts()).toHaveLength(0)
      await user.click(screen.getByRole('button', { name: 'Retirar mesmo assim' }))
      await waitFor(() => expect(puts()).toEqual([{ mapeamentos: [] }]))
    },
  )

  it.each([true, false])(
    'permite PUT [] com plano sem serviços, inclusive quando GET não lista ligações antigas (%s)',
    async (comOrfao) => {
      rotas['GET /api/planos/p1/rede'] = () =>
        json({
          ...semMapeamento,
          servicosDoPlano: [],
          unidades: [],
          mapeamentos: comOrfao
            ? [
                {
                  unidadeId: 'fora-da-rede',
                  servicoOrigemId: 'antigo',
                  servicoLocalId: 'antigo',
                },
              ]
            : [],
        })
      const user = userEvent.setup()
      renderizar()
      const limpar = await screen.findByRole('button', {
        name: 'Tirar de todas as unidades',
      })
      expect(screen.getByRole('button', { name: 'Salvar unidades' })).toBeEnabled()
      await user.click(limpar)
      expect(await screen.findByText(/inclusive ligações antigas que não aparecem aqui/)).toBeInTheDocument()
      expect(puts()).toHaveLength(0)
      await user.click(screen.getByRole('button', { name: 'Retirar mesmo assim' }))
      await waitFor(() => expect(puts()).toEqual([{ mapeamentos: [] }]))
    },
  )
})
