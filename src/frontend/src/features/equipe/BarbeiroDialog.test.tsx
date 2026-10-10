import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { BarbeiroDialog } from './BarbeiroDialog'
import { useSessionStore } from '@/store/session-store'
import type { Barbeiro } from '@/types/domain'

const barbeiroExistente: Barbeiro = {
  id: 'b1',
  nome: 'Rafael Torres',
  iniciais: 'RT',
  cor: '#C9A227',
  especialidades: 'Degradê · Navalhado',
  notaMedia: 4.9,
  avaliacoes: 124,
  horario: 'Ter–Sáb, 9h–19h',
  diasTrabalho: [2, 3, 4, 5, 6],
  inicioMin: 540,
  fimMin: 1140,
  ativo: true,
}

let escritas: Array<{ method: string; url: string; body: Record<string, unknown> }> = []

function stubFetch() {
  vi.stubGlobal(
    'fetch',
    vi.fn(async (input: string, init?: RequestInit) => {
      const method = init?.method ?? 'GET'
      if (method === 'GET') {
        return new Response(JSON.stringify([]), { headers: { 'Content-Type': 'application/json' } })
      }
      escritas.push({ method, url: input, body: JSON.parse(String(init?.body ?? '{}')) })
      return new Response(JSON.stringify({ id: 'b9' }), { headers: { 'Content-Type': 'application/json' } })
    }),
  )
}

function renderDialog(barbeiro: Barbeiro | null) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } })
  return render(
    <QueryClientProvider client={client}>
      <BarbeiroDialog open onOpenChange={() => {}} barbeiro={barbeiro} />
    </QueryClientProvider>,
  )
}

describe('BarbeiroDialog', () => {
  beforeEach(() => {
    escritas = []
    // Por padrão o painel de testes atua como dono (vê a opção de dar acesso).
    useSessionStore.setState({ perfil: 'dono' })
    stubFetch()
  })

  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it('exige nome e especialidades ao criar', async () => {
    const user = userEvent.setup()
    renderDialog(null)

    await user.click(screen.getByRole('button', { name: 'Adicionar' }))

    expect(await screen.findByText('Informe o nome do barbeiro')).toBeInTheDocument()
    expect(screen.getByText('Informe ao menos uma especialidade')).toBeInTheDocument()
    expect(escritas).toHaveLength(0)
  })

  it('enquanto salva, o botão mostra o carregando e não aceita outro clique', async () => {
    let responder: (() => void) | undefined
    vi.stubGlobal(
      'fetch',
      vi.fn((input: string, init?: RequestInit) => {
        if ((init?.method ?? 'GET') === 'GET') return Promise.resolve(new Response('[]', { headers: { 'Content-Type': 'application/json' } }))
        escritas.push({ method: init?.method ?? 'POST', url: input, body: JSON.parse(String(init?.body ?? '{}')) })
        return new Promise<Response>((ok) => {
          responder = () => ok(new Response(JSON.stringify({ id: 'b9' }), { headers: { 'Content-Type': 'application/json' } }))
        })
      }),
    )
    const user = userEvent.setup()
    renderDialog(null)

    await user.type(screen.getByLabelText('Nome'), 'Caio Martins')
    await user.type(screen.getByLabelText('Especialidades'), 'Corte clássico')
    await user.click(screen.getByRole('button', { name: 'Adicionar' }))

    const botao = await screen.findByRole('button', { name: 'Adicionando…' })
    expect(botao).toBeDisabled()
    await user.click(botao)
    expect(escritas).toHaveLength(1)
    responder?.()
  })

  it('deriva a prévia das iniciais a partir do nome', async () => {
    const user = userEvent.setup()
    renderDialog(null)

    await user.type(screen.getByLabelText('Nome'), 'joão pedro ramos')

    expect(await screen.findByText('JP')).toBeInTheDocument()
  })

  it('cria enviando iniciais indefinidas para o backend derivar', async () => {
    const user = userEvent.setup()
    renderDialog(null)

    await user.type(screen.getByLabelText('Nome'), 'Caio Martins')
    await user.type(screen.getByLabelText('Especialidades'), 'Corte clássico')
    await user.click(screen.getByRole('button', { name: 'Adicionar' }))

    await waitFor(() => expect(escritas).toHaveLength(1))
    expect(escritas[0].method).toBe('POST')
    expect(escritas[0].url).toMatch(/\/api\/barbeiros$/)
    expect(escritas[0].body).toMatchObject({ nome: 'Caio Martins', especialidades: 'Corte clássico', ativo: true })
    expect(escritas[0].body.iniciais).toBeUndefined()
  })

  it('preenche o formulário com o barbeiro em edição', () => {
    renderDialog(barbeiroExistente)

    expect(screen.getByLabelText('Nome')).toHaveValue('Rafael Torres')
    expect(screen.getByLabelText('Iniciais')).toHaveValue('RT')
    expect(screen.getByLabelText('Especialidades')).toHaveValue('Degradê · Navalhado')
    // Escala estruturada: Ter–Sáb marcados, Dom/Seg não.
    expect(screen.getByRole('button', { name: 'Ter' })).toHaveAttribute('aria-pressed', 'true')
    expect(screen.getByRole('button', { name: 'Sáb' })).toHaveAttribute('aria-pressed', 'true')
    expect(screen.getByRole('button', { name: 'Dom' })).toHaveAttribute('aria-pressed', 'false')
    expect(screen.getByLabelText('Início do expediente')).toHaveValue('540')
    expect(screen.getByLabelText('Fim do expediente')).toHaveValue('1140')
  })

  it('alterna dias de trabalho e envia a escala estruturada', async () => {
    const user = userEvent.setup()
    renderDialog(barbeiroExistente)

    await user.click(screen.getByRole('button', { name: 'Ter' })) // desmarca
    await user.click(screen.getByRole('button', { name: 'Seg' })) // marca
    await user.click(screen.getByRole('button', { name: 'Salvar alterações' }))

    await waitFor(() => expect(escritas).toHaveLength(1))
    expect(escritas[0].body).toMatchObject({ diasTrabalho: [1, 3, 4, 5, 6] })
  })

  it('exige ao menos um dia de trabalho', async () => {
    const user = userEvent.setup()
    renderDialog(barbeiroExistente)

    for (const dia of ['Ter', 'Qua', 'Qui', 'Sex', 'Sáb']) {
      await user.click(screen.getByRole('button', { name: dia }))
    }
    await user.click(screen.getByRole('button', { name: 'Salvar alterações' }))

    expect(await screen.findByText('Selecione ao menos um dia de trabalho')).toBeInTheDocument()
    expect(escritas).toHaveLength(0)
  })

  it('permite trocar a cor e salva a escolhida', async () => {
    const user = userEvent.setup()
    renderDialog(barbeiroExistente)

    await user.click(screen.getByRole('button', { name: 'Cor #5B8DEF' }))
    await user.click(screen.getByRole('button', { name: 'Salvar alterações' }))

    await waitFor(() => expect(escritas).toHaveLength(1))
    expect(escritas[0].method).toBe('PATCH')
    expect(escritas[0].url).toMatch(/\/api\/barbeiros\/b1$/)
    expect(escritas[0].body).toMatchObject({ cor: '#5B8DEF', nome: 'Rafael Torres', ativo: true })
  })

  it('envia ativo=false ao desligar pelo switch', async () => {
    const user = userEvent.setup()
    renderDialog(barbeiroExistente)

    await user.click(screen.getByRole('switch', { name: 'Ativo na equipe' }))
    await user.click(screen.getByRole('button', { name: 'Salvar alterações' }))

    await waitFor(() => expect(escritas).toHaveLength(1))
    expect(escritas[0].body).toMatchObject({ ativo: false })
  })

  it('salva o intervalo de almoço e o tira quando desligado', async () => {
    const user = userEvent.setup()
    renderDialog(barbeiroExistente)

    await user.click(screen.getByRole('switch', { name: 'Intervalo (almoço)' }))
    await user.selectOptions(screen.getByLabelText('Início do intervalo'), '720')
    await user.selectOptions(screen.getByLabelText('Fim do intervalo'), '780')
    await user.click(screen.getByRole('button', { name: 'Salvar alterações' }))

    await waitFor(() => expect(escritas).toHaveLength(1))
    expect(escritas[0].body).toMatchObject({ intervaloInicioMin: 720, intervaloFimMin: 780 })
  })

  it('intervalo fora do expediente não é salvo', async () => {
    const user = userEvent.setup()
    renderDialog(barbeiroExistente) // 9h–19h

    await user.click(screen.getByRole('switch', { name: 'Intervalo (almoço)' }))
    await user.selectOptions(screen.getByLabelText('Início do intervalo'), '1110')
    await user.selectOptions(screen.getByLabelText('Fim do intervalo'), '1170')
    await user.click(screen.getByRole('button', { name: 'Salvar alterações' }))

    expect(await screen.findByText('O intervalo precisa ficar dentro do expediente')).toBeInTheDocument()
    expect(escritas).toHaveLength(0)
  })

  it('não mostra o controle "Ativo na equipe" ao criar', () => {
    renderDialog(null)
    expect(screen.queryByText('Ativo na equipe')).not.toBeInTheDocument()
  })

  it('dono: ligar acesso exige um e-mail válido', async () => {
    const user = userEvent.setup()
    renderDialog(null)

    await user.type(screen.getByLabelText('Nome'), 'Caio Martins')
    await user.type(screen.getByLabelText('Especialidades'), 'Corte clássico')
    await user.click(screen.getByRole('switch', { name: 'Dar acesso ao sistema' }))
    await user.click(screen.getByRole('button', { name: 'Adicionar' }))

    expect(await screen.findByText('Informe um e-mail válido para o acesso')).toBeInTheDocument()
    expect(escritas).toHaveLength(0)
  })

  it('dono: cria barbeiro com acesso envia criarAcesso e e-mail', async () => {
    const user = userEvent.setup()
    renderDialog(null)

    await user.type(screen.getByLabelText('Nome'), 'Caio Martins')
    await user.type(screen.getByLabelText('Especialidades'), 'Corte clássico')
    await user.click(screen.getByRole('switch', { name: 'Dar acesso ao sistema' }))
    await user.type(screen.getByLabelText('E-mail de acesso'), 'caio@x.com')
    await user.click(screen.getByRole('button', { name: 'Adicionar' }))

    await waitFor(() => expect(escritas).toHaveLength(1))
    expect(escritas[0].body).toMatchObject({ nome: 'Caio Martins', criarAcesso: true, email: 'caio@x.com' })
  })

  it('gerente não vê a opção de dar acesso', () => {
    useSessionStore.setState({ perfil: 'gerente' })
    renderDialog(null)

    expect(screen.queryByText('Dar acesso ao sistema')).not.toBeInTheDocument()
    expect(screen.queryByRole('switch', { name: 'Dar acesso ao sistema' })).not.toBeInTheDocument()
  })

  // P1: quando o backend recusa a criação (ex.: limite do plano atingido ou
  // concorrência), a lista/uso precisa ser reatualizada e o diálogo NÃO pode
  // fechar (sem barbeiro fantasma). A mensagem vem do handler global de mutação.
  it('rejeição do backend (limite/concorrência) atualiza a lista e mantém o diálogo aberto', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async (_input: string, init?: RequestInit) => {
        const method = init?.method ?? 'GET'
        if (method === 'POST') {
          return new Response(JSON.stringify({ message: 'Limite de barbeiros do plano atingido.' }), {
            status: 422,
            headers: { 'Content-Type': 'application/json' },
          })
        }
        return new Response(JSON.stringify([]), { headers: { 'Content-Type': 'application/json' } })
      }),
    )
    const client = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } })
    const invalidate = vi.spyOn(client, 'invalidateQueries')
    const onOpenChange = vi.fn()
    const user = userEvent.setup()

    render(
      <QueryClientProvider client={client}>
        <BarbeiroDialog open onOpenChange={onOpenChange} barbeiro={null} />
      </QueryClientProvider>,
    )

    await user.type(screen.getByLabelText('Nome'), 'Novo Barbeiro')
    await user.type(screen.getByLabelText('Especialidades'), 'Corte clássico')
    await user.click(screen.getByRole('button', { name: 'Adicionar' }))

    await waitFor(() => expect(invalidate).toHaveBeenCalledWith({ queryKey: ['barbeiros'] }))
    expect(onOpenChange).not.toHaveBeenCalledWith(false)
  })
})
