import { seedAuthState } from '@/test/auth-fixture'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router-dom'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { useAuthStore } from '@/store/auth-store'
import type { Cliente } from '@/types/domain'
import { PlanoDeOutraUnidade } from './PlanoDeOutraUnidade'
import type { VinculoNaUnidade } from './plano-rede-api'

const cliente = { id: 'c9', nome: 'Cliente Filial' } as Cliente

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } })
}

const semVinculo: VinculoNaUnidade = { vinculo: null, podeVincular: true, motivo: null, impedePlanoLocal: false }
const vinculado: VinculoNaUnidade = {
  vinculo: {
    origemNome: 'Unidade Centro',
    planoNome: 'Clube Ouro',
    status: 'ativo',
    motivo: null,
    fimDoCicloPago: '2026-10-31',
    servicos: [
      { servicoId: 'l1', servicoIds: ['l1', 'l2'], servicoNome: 'Corte ou Corte infantil', ilimitado: false, limite: 4, usados: 3, restantes: 1 },
      { servicoId: 'l3', servicoIds: ['l3'], servicoNome: 'Barba', ilimitado: true, limite: null, usados: 2, restantes: null },
    ],
  },
  podeVincular: false,
  motivo: null,
  impedePlanoLocal: true,
}

type Rota = (init?: RequestInit) => Response | Promise<Response>
let rotas: Record<string, Rota>
let fetchMock: ReturnType<typeof vi.fn>

function chamadas(metodo: string, caminho: string) {
  return fetchMock.mock.calls.filter(([url, init]) => String(url).endsWith(caminho) && (init?.method ?? 'GET') === metodo)
}

function arvore(qc: QueryClient) {
  return (
    <QueryClientProvider client={qc}>
      <MemoryRouter initialEntries={['/conta/assinaturas']}>
        <PlanoDeOutraUnidade />
      </MemoryRouter>
    </QueryClientProvider>
  )
}

function novoQc() {
  return new QueryClient({ defaultOptions: { queries: { retry: false } } })
}

describe('PlanoDeOutraUnidade (cliente na filial)', () => {
  beforeEach(async () => {
    localStorage.clear()
    seedAuthState({ clienteToken: 'token-filial', cliente })
    sessionStorage.clear()
    rotas = { 'GET /api/rede/vinculo': () => json(semVinculo) }
    fetchMock = vi.fn(async (input: string, init?: RequestInit) => {
      const caminho = new URL(String(input), 'http://localhost').pathname
      const rota = rotas[`${init?.method ?? 'GET'} ${caminho}`]
      return rota ? rota(init) : json({ message: 'Não encontrado' }, 404)
    })
    vi.stubGlobal('fetch', fetchMock)
  })

  afterEach(async () => {
    vi.unstubAllGlobals()
    vi.restoreAllMocks()
    seedAuthState({ clienteToken: null, cliente: null })
  })

  it('usa o código (com ou sem hífen) e passa a mostrar só o saldo mínimo do benefício', async () => {
    rotas['POST /api/rede/vinculo'] = () => {
      rotas['GET /api/rede/vinculo'] = () => json(vinculado)
      return json(vinculado)
    }
    const user = userEvent.setup()
    render(arvore(novoQc()))

    const campo = await screen.findByLabelText('Código de uso único')
    await user.type(campo, 'abcd-2345')
    await user.click(screen.getByRole('button', { name: 'Vincular plano' }))

    expect(await screen.findByText('Clube Ouro')).toBeInTheDocument()
    const [, init] = chamadas('POST', '/api/rede/vinculo')[0]
    expect(JSON.parse(String(init?.body))).toEqual({ codigo: 'ABCD-2345' })
    expect(screen.getByText('Plano da unidade Unidade Centro')).toBeInTheDocument()
    expect(screen.getByText('Corte ou Corte infantil')).toBeInTheDocument()
    expect(screen.getByText('1 de 4 disponível(is)')).toBeInTheDocument()
    expect(screen.getByText('Ilimitado')).toBeInTheDocument()
    expect(screen.getByText('31/10/2026')).toBeInTheDocument()
    // O campo do código sai da tela; nada fica guardado no navegador.
    expect(screen.queryByLabelText('Código de uso único')).not.toBeInTheDocument()
    expect(JSON.stringify({ ...localStorage, ...sessionStorage })).not.toContain('ABCD')
    expect(window.location.href).not.toContain('ABCD')
  })

  it('código inválido, expirado ou de outra unidade: erro no próprio campo', async () => {
    const msg = 'Código inválido ou expirado. Gere um novo na unidade onde você assina.'
    rotas['POST /api/rede/vinculo'] = () => json({ message: msg, errors: { codigo: [msg] } }, 422)
    const user = userEvent.setup()
    render(arvore(novoQc()))

    await user.type(await screen.findByLabelText('Código de uso único'), 'ZZZZ9999')
    await user.click(screen.getByRole('button', { name: 'Vincular plano' }))

    expect(await screen.findByRole('alert')).toHaveTextContent(msg)
    expect(screen.getByLabelText('Código de uso único')).toHaveAttribute('aria-invalid', 'true')
    expect(screen.queryByText('Clube Ouro')).not.toBeInTheDocument()
  })

  it('plano local vigente (exclusividade) volta como errors.codigo e é mostrado', async () => {
    const msg = 'Você já tem um plano desta barbearia. Cancele-o antes de usar o plano da rede.'
    rotas['POST /api/rede/vinculo'] = () => json({ message: msg, errors: { codigo: [msg] } }, 422)
    const user = userEvent.setup()
    render(arvore(novoQc()))

    await user.type(await screen.findByLabelText('Código de uso único'), 'ABCD2345')
    await user.click(screen.getByRole('button', { name: 'Vincular plano' }))
    expect(await screen.findByRole('alert')).toHaveTextContent(msg)
  })

  it('limite de tentativas (429): mensagem clara e o campo é limpo', async () => {
    rotas['POST /api/rede/vinculo'] = () => json({ message: 'Too Many Attempts.' }, 429)
    const user = userEvent.setup()
    render(arvore(novoQc()))

    const campo = await screen.findByLabelText('Código de uso único')
    await user.type(campo, 'ABCD2345')
    await user.click(screen.getByRole('button', { name: 'Vincular plano' }))

    expect(await screen.findByRole('alert')).toHaveTextContent(/Aguarde/)
    expect(campo).toHaveValue('')
  })

  it('com plano local, explica por que não pode vincular e não mostra o campo', async () => {
    rotas['GET /api/rede/vinculo'] = () =>
      json({ vinculo: null, podeVincular: false, motivo: 'Você já tem um plano desta unidade. Não é possível usar o plano da rede junto.' })
    render(arvore(novoQc()))

    expect(await screen.findByText(/Não é possível usar o plano da rede junto/)).toBeInTheDocument()
    expect(screen.queryByLabelText('Código de uso único')).not.toBeInTheDocument()
  })

  it('vínculo bloqueado (estorno/ciclo encerrado) mostra o motivo e nenhum saldo', async () => {
    rotas['GET /api/rede/vinculo'] = () =>
      json({ ...vinculado, vinculo: { ...vinculado.vinculo!, status: 'bloqueado', motivo: 'O pagamento do plano foi estornado.' } })
    render(arvore(novoQc()))

    expect(await screen.findByText('O pagamento do plano foi estornado.')).toBeInTheDocument()
    expect(screen.getByText('bloqueado')).toBeInTheDocument()
    expect(screen.queryByText('1 de 4 disponível(is)')).not.toBeInTheDocument()
  })

  it('não reaproveita saldo em cache: ao voltar à tela, vale o que o servidor disser (vínculo revogado)', async () => {
    rotas['GET /api/rede/vinculo'] = () => json(vinculado)
    const qc = novoQc()
    const primeira = render(arvore(qc))
    expect(await screen.findByText('1 de 4 disponível(is)')).toBeInTheDocument()
    primeira.unmount()

    rotas['GET /api/rede/vinculo'] = () => json(semVinculo)
    render(arvore(qc))
    // Sem dado guardado: nunca mostra o saldo anterior enquanto consulta.
    expect(screen.queryByText('1 de 4 disponível(is)')).not.toBeInTheDocument()
    expect(await screen.findByLabelText('Código de uso único')).toBeInTheDocument()
    expect(screen.queryByText('Clube Ouro')).not.toBeInTheDocument()
    expect(chamadas('GET', '/api/rede/vinculo')).toHaveLength(2)
  })

  it('desfazer o vínculo exige confirmação e recarrega o estado do servidor', async () => {
    let desfeito = false
    rotas['GET /api/rede/vinculo'] = () => json(desfeito ? semVinculo : vinculado)
    rotas['DELETE /api/rede/vinculo'] = () => {
      desfeito = true
      return json(semVinculo)
    }
    const user = userEvent.setup()
    render(arvore(novoQc()))

    await user.click(await screen.findByRole('button', { name: 'Desfazer vínculo' }))
    expect(await screen.findByText('Desfazer o vínculo com o plano da rede?')).toBeInTheDocument()
    expect(chamadas('DELETE', '/api/rede/vinculo')).toHaveLength(0)
    const botoes = screen.getAllByRole('button', { name: 'Desfazer vínculo' })
    await user.click(botoes[botoes.length - 1])

    await waitFor(() => expect(chamadas('DELETE', '/api/rede/vinculo')).toHaveLength(1))
    expect(await screen.findByLabelText('Código de uso único')).toBeInTheDocument()
  })

  it('sair da conta apaga o código digitado', async () => {
    const user = userEvent.setup()
    const qc = novoQc()
    render(arvore(qc))
    await user.type(await screen.findByLabelText('Código de uso único'), 'ABCD')
    act(() => seedAuthState({ clienteToken: null, cliente: null }))
    expect(screen.queryByDisplayValue('ABCD')).not.toBeInTheDocument()
  })

  it('resposta do POST após logout e clear não recria vínculo nem dados privados no cache', async () => {
    let responder!: (r: Response) => void
    rotas['POST /api/rede/vinculo'] = () => new Promise((resolve) => { responder = resolve })
    const user = userEvent.setup()
    const qc = novoQc()
    const tela = render(arvore(qc))
    await user.type(await screen.findByLabelText('Código de uso único'), 'ABCD2345')
    await user.click(screen.getByRole('button', { name: 'Vincular plano' }))
    await waitFor(() => expect(responder).toBeDefined())
    await act(async () => {
      await useAuthStore.getState().clearCliente()
      tela.unmount()
      qc.clear()
    })
    await act(async () => { responder(json(vinculado)) })
    expect(qc.getQueryCache().getAll()).toHaveLength(0)
    expect(qc.getQueryData(['rede', 'vinculo'])).toBeUndefined()
  })
})
