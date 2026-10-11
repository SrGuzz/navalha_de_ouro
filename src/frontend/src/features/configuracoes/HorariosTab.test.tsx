import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { RouterProvider, createMemoryRouter } from 'react-router-dom'
import { ConfiguracoesPage } from './ConfiguracoesPage'
import type { Barbearia } from '@/types/domain'

const barbearia: Barbearia = {
  id: 'x',
  nome: 'Navalha de Ouro',
  horarios: [
    { aberto: false, inicioMin: 480, fimMin: 1200 }, // domingo
    { aberto: false, inicioMin: 480, fimMin: 1200 }, // segunda
    { aberto: true, inicioMin: 480, fimMin: 1200 }, // terça
    { aberto: true, inicioMin: 480, fimMin: 1200 }, // quarta
    { aberto: true, inicioMin: 480, fimMin: 1200 }, // quinta
    { aberto: true, inicioMin: 480, fimMin: 1200 }, // sexta
    { aberto: true, inicioMin: 480, fimMin: 1080 }, // sábado
  ],
}

let escritas: Array<{ method: string; body: Record<string, unknown> }> = []
/** Resposta do PATCH (padrão: sucesso devolvendo o que foi enviado). */
let respostaSalvar: (corpo: Record<string, unknown>) => Response | Promise<Response>
/** O que o "servidor" tem gravado: o PATCH bem-sucedido atualiza, o GET devolve. */
let estado: Barbearia
const json = (corpo: unknown) => new Response(JSON.stringify(corpo), { headers: { 'Content-Type': 'application/json' } })
function gravar(corpo: Record<string, unknown>): Response {
  estado = { ...estado, ...corpo }
  return json(estado)
}

function renderHorarios() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } })
  return render(
    <QueryClientProvider client={client}>
      <ConfiguracoesPage />
    </QueryClientProvider>,
  )
}

describe('Configurações > Horários', () => {
  beforeEach(() => {
    escritas = []
    estado = barbearia
    respostaSalvar = gravar
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: string, init?: RequestInit) => {
        const method = init?.method ?? 'GET'
        if (method !== 'GET') {
          const corpo = JSON.parse(String(init?.body ?? '{}'))
          escritas.push({ method, body: corpo })
          return respostaSalvar(corpo)
        }
        return json(input.includes('/api/barbearia') ? estado : [])
      }),
    )
  })

  afterEach(() => vi.unstubAllGlobals())

  async function abrirAba() {
    const user = userEvent.setup()
    renderHorarios()
    await user.click(screen.getByRole('button', { name: 'Horários' }))
    return user
  }

  // O switch sozinho não comunicava nada — parecia "habilitar edição".
  it('escreve o estado de cada dia ao lado do switch', async () => {
    await abrirAba()

    // Conta só na lista de dias: o resumo lateral também diz "Fechado".
    const lista = await screen.findByRole('region', { name: 'Horários de atendimento' })
    await waitFor(() => expect(within(lista).getAllByText('Aberto')).toHaveLength(5))
    expect(within(lista).getAllByText('Fechado')).toHaveLength(2)
  })

  it('dá nome acessível ao switch e cabeçalho à coluna', async () => {
    await abrirAba()

    await waitFor(() => expect(screen.getByRole('switch', { name: 'Abrir Terça' })).toBeInTheDocument())
    expect(screen.getByRole('switch', { name: 'Abrir Domingo' })).not.toBeChecked()
    expect(screen.getByText('Abre neste dia?')).toBeInTheDocument()
  })

  it('explica o dia fechado em vez de deixar a linha vazia', async () => {
    await abrirAba()

    await waitFor(() => expect(screen.getAllByText('Não atende neste dia')).toHaveLength(2))
  })

  it('abrir um dia revela os horários e salva o expediente', async () => {
    const user = await abrirAba()

    const domingo = await screen.findByRole('switch', { name: 'Abrir Domingo' })
    await user.click(domingo)

    expect(screen.getByLabelText('Abertura Domingo')).toBeInTheDocument()
    expect(screen.getByLabelText('Fechamento Domingo')).toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: 'Salvar horários' }))

    await waitFor(() => expect(escritas).toHaveLength(1))
    const horarios = escritas[0].body.horarios as Array<{ aberto: boolean }>
    expect(horarios[0].aberto).toBe(true)
    expect(horarios[1].aberto).toBe(false)
  })
  const salvar = () => screen.getByRole('button', { name: 'Salvar horários' })

  it('começa desabilitado, habilita ao mudar e volta a desabilitar ao desfazer', async () => {
    const user = await abrirAba()
    const domingo = await screen.findByRole('switch', { name: 'Abrir Domingo' })
    expect(salvar()).toBeDisabled()

    await user.click(domingo)
    expect(salvar()).toBeEnabled()
    expect(screen.getByText('Alterações não salvas')).toBeInTheDocument()

    await user.click(domingo)
    expect(salvar()).toBeDisabled()

    // Mudar o horário e voltar ao valor carregado também desabilita.
    await user.selectOptions(screen.getByLabelText('Abertura Terça'), '540')
    expect(salvar()).toBeEnabled()
    await user.selectOptions(screen.getByLabelText('Abertura Terça'), '480')
    expect(salvar()).toBeDisabled()
  })

  it('dia fechado: campos desabilitados guardando o horário para reabrir', async () => {
    const user = await abrirAba()
    const abertura = await screen.findByLabelText('Abertura Domingo')
    expect(abertura).toBeDisabled()
    expect(abertura).toHaveValue('480')
    expect(screen.getByLabelText('Fechamento Domingo')).toHaveValue('1200')

    // Fechar um dia aberto preserva o horário dele.
    await user.click(screen.getByRole('switch', { name: 'Abrir Sábado' }))
    expect(screen.getByLabelText('Fechamento Sábado')).toBeDisabled()
    expect(screen.getByLabelText('Fechamento Sábado')).toHaveValue('1080')
  })

  it('fechamento antes da abertura: avisa e não deixa salvar', async () => {
    const user = await abrirAba()
    await screen.findByLabelText('Abertura Sábado')

    await user.selectOptions(screen.getByLabelText('Abertura Sábado'), '1080') // abre 18h, fecha 18h
    expect(screen.getByRole('alert')).toHaveTextContent('O fechamento deve ser depois da abertura.')
    expect(screen.getByLabelText('Fechamento Sábado')).toHaveAttribute('aria-invalid', 'true')
    expect(salvar()).toBeDisabled()

    await user.selectOptions(screen.getByLabelText('Fechamento Sábado'), '1200')
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
    expect(salvar()).toBeEnabled()
  })

  it('salvando: mostra o carregando, envia uma vez só e depois confirma e desabilita', async () => {
    let responder: (() => void) | undefined
    respostaSalvar = (corpo) =>
      new Promise<Response>((ok) => {
        responder = () => ok(gravar(corpo))
      })
    const user = await abrirAba()
    await user.click(await screen.findByRole('switch', { name: 'Abrir Domingo' }))

    fireEvent.click(salvar())
    const carregando = await screen.findByRole('button', { name: 'Salvando…' })
    expect(carregando).toBeDisabled()
    fireEvent.click(carregando)
    expect(escritas).toHaveLength(1)

    await act(async () => responder?.())
    expect(await screen.findByText('Horários salvos')).toBeInTheDocument()
    expect(salvar()).toBeDisabled()
    // O formulário passa a refletir o que foi gravado (domingo aberto).
    expect(screen.getByRole('switch', { name: 'Abrir Domingo' })).toBeChecked()
  })

  it('erro ao salvar: mantém as alterações e permite tentar de novo', async () => {
    respostaSalvar = () =>
      new Response(JSON.stringify({ message: 'Falhou' }), { status: 500, headers: { 'Content-Type': 'application/json' } })
    const user = await abrirAba()
    await user.click(await screen.findByRole('switch', { name: 'Abrir Domingo' }))

    await user.click(salvar())
    await waitFor(() => expect(escritas).toHaveLength(1))
    await waitFor(() => expect(salvar()).toBeEnabled())
    expect(screen.getByRole('switch', { name: 'Abrir Domingo' })).toBeChecked()
    expect(screen.queryByText('Horários salvos')).not.toBeInTheDocument()
  })

  it('com alterações não salvas, avisa ao fechar a aba', async () => {
    const user = await abrirAba()
    await user.click(await screen.findByRole('switch', { name: 'Abrir Domingo' }))

    const evento = new Event('beforeunload', { cancelable: true })
    window.dispatchEvent(evento)
    expect(evento.defaultPrevented).toBe(true)
  })

  it('com alterações não salvas, confirma antes de ir para outra tela', async () => {
    const client = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } })
    const router = createMemoryRouter(
      [
        { path: '/admin/configuracoes', element: <ConfiguracoesPage /> },
        { path: '/admin', element: <div>PAINEL</div> },
      ],
      { initialEntries: ['/admin/configuracoes'] },
    )
    const user = userEvent.setup()
    render(
      <QueryClientProvider client={client}>
        <RouterProvider router={router} />
      </QueryClientProvider>,
    )
    await user.click(screen.getByRole('button', { name: 'Horários' }))
    await user.click(await screen.findByRole('switch', { name: 'Abrir Domingo' }))

    await act(() => router.navigate('/admin'))
    expect(await screen.findByText('Sair sem salvar?')).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Continuar editando' }))
    expect(screen.queryByText('PAINEL')).not.toBeInTheDocument()

    await act(() => router.navigate('/admin'))
    await user.click(await screen.findByRole('button', { name: 'Sair sem salvar' }))
    expect(await screen.findByText('PAINEL')).toBeInTheDocument()
  })

  it('copia o horário do primeiro dia aberto para segunda a sexta', async () => {
    const user = await abrirAba()
    await screen.findByLabelText('Abertura Terça')
    await user.selectOptions(screen.getByLabelText('Abertura Terça'), '540')

    await user.click(screen.getByRole('button', { name: /Copiar horários/ }))
    await user.click(await screen.findByRole('menuitem', { name: 'Abrir de segunda a sexta' }))

    expect(screen.getByRole('switch', { name: 'Abrir Segunda' })).toBeChecked()
    expect(screen.getByLabelText('Abertura Segunda')).toHaveValue('540')
    expect(screen.getByLabelText('Abertura Sexta')).toHaveValue('540')
    // Sábado e domingo ficam como estavam.
    expect(screen.getByLabelText('Fechamento Sábado')).toHaveValue('1080')
    expect(screen.getByRole('switch', { name: 'Abrir Domingo' })).not.toBeChecked()
  })

  it('resume a semana ao lado: dias abertos, faixa e horas', async () => {
    await abrirAba()
    const resumo = (await screen.findByRole('heading', { name: 'Resumo semanal' })).closest('section') as HTMLElement
    await waitFor(() => expect(within(resumo).getByText('5 dias')).toBeInTheDocument())
    expect(within(resumo).getByText('Terça a sábado')).toBeInTheDocument()
    // 4 dias de 12h + sábado de 10h.
    expect(within(resumo).getByText('58h')).toBeInTheDocument()
  })

  it('trocar de aba com alterações não salvas pede confirmação', async () => {
    const user = await abrirAba()
    await user.click(await screen.findByRole('switch', { name: 'Abrir Domingo' }))

    await user.click(screen.getByRole('button', { name: 'Divulgação' }))
    expect(await screen.findByText('Sair sem salvar?')).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Continuar editando' }))
    expect(screen.getByRole('switch', { name: 'Abrir Domingo' })).toBeChecked()

    await user.click(screen.getByRole('button', { name: 'Divulgação' }))
    await user.click(await screen.findByRole('button', { name: 'Sair sem salvar' }))
    await waitFor(() => expect(screen.queryByRole('switch', { name: 'Abrir Domingo' })).not.toBeInTheDocument())
  })

  it('sem alterações, troca de aba direto', async () => {
    const user = await abrirAba()
    await screen.findByRole('switch', { name: 'Abrir Domingo' })
    await user.click(screen.getByRole('button', { name: 'Divulgação' }))
    expect(screen.queryByText('Sair sem salvar?')).not.toBeInTheDocument()
    expect(screen.queryByRole('switch', { name: 'Abrir Domingo' })).not.toBeInTheDocument()
  })
})
