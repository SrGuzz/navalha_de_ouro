import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router-dom'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { useAuthStore } from '@/store/auth-store'
import type { Cliente } from '@/types/domain'
import { UsarEmOutraUnidade } from './UsarEmOutraUnidade'
import type { AssinaturaNaRede } from './plano-rede-api'

const cliente = { id: 'c1', nome: 'Cliente' } as Cliente

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } })
}

const assinaturaNaRede: AssinaturaNaRede = {
  disponivel: true,
  motivo: null,
  assinaturaId: 'as1',
  planoNome: 'Clube Ouro',
  fimDoCicloPago: '2026-10-31',
  unidades: [
    { id: 'u2', nome: 'Unidade Norte', url: 'https://norte.exemplo.test/login', servicos: [{ servicoOrigemNome: 'Corte', servicoLocalNome: 'Corte masculino' }], vinculado: false },
    { id: 'u3', nome: 'Unidade Sul', url: 'https://sul.exemplo.test/login', servicos: [], vinculado: true },
  ],
}

type Rota = (init?: RequestInit) => Response | Promise<Response>
let rotas: Record<string, Rota>
let fetchMock: ReturnType<typeof vi.fn>

function chamadas(metodo: string, caminho: string) {
  return fetchMock.mock.calls.filter(([url, init]) => String(url).endsWith(caminho) && (init?.method ?? 'GET') === metodo)
}

function renderizar() {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  return render(
    <QueryClientProvider client={qc}>
      <MemoryRouter initialEntries={['/conta/assinaturas']}>
        <UsarEmOutraUnidade />
      </MemoryRouter>
    </QueryClientProvider>,
  )
}

function emMinutos(min: number) {
  return new Date(Date.now() + min * 60_000).toISOString()
}

describe('UsarEmOutraUnidade (cliente na origem)', () => {
  beforeEach(() => {
    useAuthStore.setState({ clienteToken: 'token-cliente', cliente })
    localStorage.clear()
    sessionStorage.clear()
    rotas = {
      'GET /api/assinatura/rede': () => json(assinaturaNaRede),
      'POST /api/assinatura/rede/codigos': (init) => {
        const { unidadeId } = JSON.parse(String(init?.body)) as { unidadeId: string }
        const unidade = assinaturaNaRede.unidades.find((u) => u.id === unidadeId)!
        return json({ codigo: unidadeId === 'u2' ? 'ABCD-2345' : 'WXYZ-6789', expiraEm: emMinutos(15), unidade: { id: unidade.id, nome: unidade.nome, url: unidade.url } }, 201)
      },
    }
    fetchMock = vi.fn(async (input: string, init?: RequestInit) => {
      const caminho = new URL(String(input), 'http://localhost').pathname
      const rota = rotas[`${init?.method ?? 'GET'} ${caminho}`]
      return rota ? rota(init) : json({ message: 'Não encontrado' }, 404)
    })
    vi.stubGlobal('fetch', fetchMock)
  })

  afterEach(() => {
    vi.unstubAllGlobals()
    vi.restoreAllMocks()
    useAuthStore.setState({ clienteToken: null, cliente: null })
  })

  it('gera código para a unidade escolhida, avisa do login próprio e nunca grava o código fora da memória', async () => {
    const log = vi.spyOn(console, 'log')
    const user = userEvent.setup()
    renderizar()

    expect(await screen.findByText('Usar o plano em outra unidade')).toBeInTheDocument()
    expect(screen.getByText(/vale para horários até 31\/10\/2026/)).toBeInTheDocument()
    expect(screen.getByRole('button', { name: /Gerar código/ })).toBeDisabled()

    await user.click(screen.getByRole('radio', { name: /Unidade Norte/ }))
    expect(screen.getByText(/tem login próprio/)).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: /Gerar código/ }))

    expect(await screen.findByLabelText('Código de uso único')).toHaveTextContent('ABCD-2345')
    const [, init] = chamadas('POST', '/api/assinatura/rede/codigos')[0]
    expect(JSON.parse(String(init?.body))).toEqual({ unidadeId: 'u2' })
    // O link para a unidade é o do servidor, sem o código.
    const link = screen.getByRole('link', { name: /Abrir a Unidade Norte/ })
    expect(link).toHaveAttribute('href', 'https://norte.exemplo.test/login')
    expect(link.getAttribute('href')).not.toContain('ABCD')
    expect(window.location.href).not.toContain('ABCD')
    expect(JSON.stringify({ ...localStorage })).not.toContain('ABCD')
    expect(JSON.stringify({ ...sessionStorage })).not.toContain('ABCD')
    expect(log.mock.calls.flat().join(' ')).not.toContain('ABCD')
  })

  it('trocar a unidade escolhida apaga o código anterior', async () => {
    const user = userEvent.setup()
    renderizar()
    await user.click(await screen.findByRole('radio', { name: /Unidade Norte/ }))
    await user.click(screen.getByRole('button', { name: /Gerar código/ }))
    await screen.findByText('ABCD-2345')

    await user.click(screen.getByRole('radio', { name: /Unidade Sul/ }))
    expect(screen.queryByText('ABCD-2345')).not.toBeInTheDocument()
  })

  it('ocultar e sair da conta apagam o código', async () => {
    const user = userEvent.setup()
    renderizar()
    await user.click(await screen.findByRole('radio', { name: /Unidade Norte/ }))
    await user.click(screen.getByRole('button', { name: /Gerar código/ }))
    await screen.findByText('ABCD-2345')
    await user.click(screen.getByRole('button', { name: 'Ocultar código' }))
    expect(screen.queryByText('ABCD-2345')).not.toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: /Gerar código/ }))
    await screen.findByText('ABCD-2345')
    act(() => useAuthStore.setState({ clienteToken: null, cliente: null }))
    expect(screen.queryByText('ABCD-2345')).not.toBeInTheDocument()
  })

  it('o código some sozinho ao expirar', async () => {
    rotas['POST /api/assinatura/rede/codigos'] = () =>
      json({ codigo: 'ABCD-2345', expiraEm: new Date(Date.now() + 1200).toISOString(), unidade: { id: 'u2', nome: 'Unidade Norte', url: 'https://norte.exemplo.test/login' } }, 201)
    const user = userEvent.setup()
    renderizar()
    await user.click(await screen.findByRole('radio', { name: /Unidade Norte/ }))
    await user.click(screen.getByRole('button', { name: /Gerar código/ }))
    await screen.findByText('ABCD-2345')

    await waitFor(() => expect(screen.queryByText('ABCD-2345')).not.toBeInTheDocument(), { timeout: 4000 })
    expect(screen.getByText(/O código expirou/)).toBeInTheDocument()
  })

  it('limite de tentativas (429) aparece no próprio bloco, com o aviso do servidor', async () => {
    rotas['POST /api/assinatura/rede/codigos'] = () =>
      json({ message: 'Aguarde alguns minutos para gerar outro código.' }, 429)
    const user = userEvent.setup()
    renderizar()
    await user.click(await screen.findByRole('radio', { name: /Unidade Norte/ }))
    await user.click(screen.getByRole('button', { name: /Gerar código/ }))

    expect(await screen.findByRole('alert')).toHaveTextContent('Aguarde alguns minutos para gerar outro código.')
    expect(screen.queryByLabelText('Código de uso único')).not.toBeInTheDocument()
  })

  it('assinatura não paga (422 errors.assinatura) mostra o motivo sem código', async () => {
    rotas['POST /api/assinatura/rede/codigos'] = () =>
      json({ message: 'x', errors: { assinatura: ['Sua assinatura precisa estar paga para usar em outras unidades.'] } }, 422)
    const user = userEvent.setup()
    renderizar()
    await user.click(await screen.findByRole('radio', { name: /Unidade Norte/ }))
    await user.click(screen.getByRole('button', { name: /Gerar código/ }))

    expect(await screen.findByRole('alert')).toHaveTextContent('Sua assinatura precisa estar paga para usar em outras unidades.')
  })

  it('indisponível (estorno/inadimplência/ciclo encerrado): só o motivo, sem gerar código', async () => {
    rotas['GET /api/assinatura/rede'] = () =>
      json({ ...assinaturaNaRede, disponivel: false, motivo: 'O pagamento do seu plano foi estornado.' })
    renderizar()

    expect(await screen.findByText('O pagamento do seu plano foi estornado.')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /Gerar código/ })).not.toBeInTheDocument()
    expect(screen.queryByRole('radio')).not.toBeInTheDocument()
  })

  it('sem unidade que aceite o plano, o bloco não aparece', async () => {
    rotas['GET /api/assinatura/rede'] = () => json({ ...assinaturaNaRede, disponivel: false, unidades: [] })
    const { container } = renderizar()
    await waitFor(() => expect(chamadas('GET', '/api/assinatura/rede')).toHaveLength(1))
    await waitFor(() => expect(container).toBeEmptyDOMElement())
  })

  it('desvincular uma unidade pede confirmação antes de chamar o servidor', async () => {
    rotas['DELETE /api/assinatura/rede/vinculos/u3'] = () => json({ ...assinaturaNaRede })
    const user = userEvent.setup()
    renderizar()
    await user.click(await screen.findByRole('button', { name: 'Desvincular desta unidade' }))

    expect(await screen.findByText('Desvincular a Unidade Sul?')).toBeInTheDocument()
    expect(chamadas('DELETE', '/api/assinatura/rede/vinculos/u3')).toHaveLength(0)
    await user.click(screen.getByRole('button', { name: 'Desvincular' }))
    await waitFor(() => expect(chamadas('DELETE', '/api/assinatura/rede/vinculos/u3')).toHaveLength(1))
  })

  it('apaga o código da mesma unidade após DELETE, mas preserva o de outra unidade', async () => {
    rotas['GET /api/assinatura/rede'] = () => json({ ...assinaturaNaRede, unidades: assinaturaNaRede.unidades.map((u) => ({ ...u, vinculado: true })) })
    rotas['DELETE /api/assinatura/rede/vinculos/u2'] = () => json(assinaturaNaRede)
    rotas['DELETE /api/assinatura/rede/vinculos/u3'] = () => json(assinaturaNaRede)
    const user = userEvent.setup()
    renderizar()
    await user.click(await screen.findByRole('radio', { name: /Unidade Norte/ }))
    await user.click(screen.getByRole('button', { name: /Gerar código/ }))
    await screen.findByText('ABCD-2345')
    await user.click(screen.getAllByRole('button', { name: 'Desvincular desta unidade' })[1])
    await user.click(screen.getByRole('button', { name: 'Desvincular' }))
    await waitFor(() => expect(chamadas('DELETE', '/api/assinatura/rede/vinculos/u3')).toHaveLength(1))
    expect(screen.getByText('ABCD-2345')).toBeInTheDocument()
    await user.click(screen.getAllByRole('button', { name: 'Desvincular desta unidade' })[0])
    await user.click(screen.getByRole('button', { name: 'Desvincular' }))
    await waitFor(() => expect(screen.queryByText('ABCD-2345')).not.toBeInTheDocument())
  })

  it('422 ao gerar reconsulta elegibilidade e deixa de oferecer novos códigos quando o ciclo encerrou', async () => {
    rotas['POST /api/assinatura/rede/codigos'] = () => {
      rotas['GET /api/assinatura/rede'] = () => json({ ...assinaturaNaRede, disponivel: false, motivo: 'O ciclo pago encerrou.' })
      return json({ message: 'Ciclo encerrado.', errors: { assinatura: ['O ciclo pago encerrou.'] } }, 422)
    }
    const user = userEvent.setup()
    renderizar()
    await user.click(await screen.findByRole('radio', { name: /Unidade Norte/ }))
    await user.click(screen.getByRole('button', { name: /Gerar código/ }))
    expect(await screen.findByText('O ciclo pago encerrou.')).toBeInTheDocument()
    await waitFor(() => expect(chamadas('GET', '/api/assinatura/rede')).toHaveLength(2))
    expect(screen.queryByRole('button', { name: /Gerar código/ })).not.toBeInTheDocument()
  })

  it('DELETE apaga código revogado sem aguardar o GET de atualização terminar', async () => {
    let revogado = false
    let responder!: (r: Response) => void
    rotas['GET /api/assinatura/rede'] = () => revogado
      ? new Promise((resolve) => { responder = resolve })
      : json({ ...assinaturaNaRede, unidades: assinaturaNaRede.unidades.map((u) => ({ ...u, vinculado: true })) })
    rotas['DELETE /api/assinatura/rede/vinculos/u2'] = () => {
      revogado = true
      return json(assinaturaNaRede)
    }
    const user = userEvent.setup()
    renderizar()
    await user.click(await screen.findByRole('radio', { name: /Unidade Norte/ }))
    await user.click(screen.getByRole('button', { name: /Gerar código/ }))
    await screen.findByText('ABCD-2345')
    await user.click(screen.getAllByRole('button', { name: 'Desvincular desta unidade' })[0])
    await user.click(screen.getByRole('button', { name: 'Desvincular' }))
    await waitFor(() => expect(responder).toBeDefined())
    await waitFor(() => expect(screen.queryByText('ABCD-2345')).not.toBeInTheDocument())
    await act(async () => { responder(json(assinaturaNaRede)) })
  })
})
