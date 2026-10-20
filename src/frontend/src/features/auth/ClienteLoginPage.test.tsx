import { seedAuthState } from '@/test/auth-fixture'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter, useLocation } from 'react-router-dom'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { ClienteLoginPage } from './ClienteLoginPage'
import { useAuthStore } from '@/store/auth-store'

function stubFetch(ok: boolean) {
  vi.stubGlobal(
    'fetch',
    vi.fn(async () => {
      if (!ok) {
        return new Response(JSON.stringify({ message: 'E-mail/telefone ou senha inválidos.', errors: {} }), {
          status: 422,
          headers: { 'Content-Type': 'application/json' },
        })
      }
      return new Response(
        JSON.stringify({
          token: 't1',
          cliente: {
            id: 'c1', nome: 'Thiago Prado', telefone: '(11) 98712-4432', clienteDesde: '2023-03-12',
            visitas: 1, faltas: 0, fidelidadeSelos: 0, creditos: 0,
          },
        }),
        { headers: { 'Content-Type': 'application/json' } },
      )
    }),
  )
}

function LocationProbe() {
  const location = useLocation()
  return <output data-testid="location">{location.pathname}{location.search}{location.hash}</output>
}

function renderPage(path = '/login') {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  const view = render(
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={[path]}>
        <ClienteLoginPage />
        <LocationProbe />
      </MemoryRouter>
    </QueryClientProvider>,
  )
  return { ...view, client }
}

const codigo = 'A'.repeat(48)
const vinculoPath = `/login?erro=google_conflito_conta#vinculo=${codigo}`
const setClienteOriginal = useAuthStore.getState().setCliente

async function preencherLogin() {
  const user = userEvent.setup()
  await user.type(screen.getByLabelText('E-mail ou telefone'), 'thiago.prado@gmail.com')
  await user.type(screen.getByLabelText('Senha'), 'senha1234')
  return user
}

describe('ClienteLoginPage', () => {
  beforeEach(() => {
    seedAuthState({ adminToken: null, admin: null, clienteToken: null, cliente: null, platformToken: null, platform: null })
  })
  afterEach(() => {
    useAuthStore.setState({ setCliente: setClienteOriginal })
    vi.unstubAllGlobals()
  })

  it('faz login e guarda a sessão do cliente', async () => {
    stubFetch(true)
    const user = userEvent.setup()
    renderPage()

    await user.type(screen.getByLabelText('E-mail ou telefone'), 'thiago.prado@gmail.com')
    await user.type(screen.getByLabelText('Senha'), 'senha1234')
    await user.click(screen.getByRole('button', { name: 'Entrar' }))

    await waitFor(() => expect(useAuthStore.getState().cliente?.id).toBe('c1'))
    expect(useAuthStore.getState().clienteToken).toBe('t1')
    const request = vi.mocked(fetch).mock.calls.find(([url]) => String(url).endsWith('/api/auth/cliente/login'))
    expect(JSON.parse(String(request?.[1]?.body))).toEqual({ identificador: 'thiago.prado@gmail.com', password: 'senha1234' })
    await waitFor(() => expect(screen.getByTestId('location')).toHaveTextContent('/conta'))
  })

  it('exibe o NOME DA BARBEARIA (tenant) na arte, não uma marca fixa', async () => {
    // GET /api/barbearia devolve o nome do tenant; o login deve mostrá-lo.
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: string) => {
        const url = String(input)
        if (url.includes('/api/barbearia')) {
          return new Response(JSON.stringify({ id: 't1', nome: 'Barbearia Imperial', horarios: [] }), {
            headers: { 'Content-Type': 'application/json' },
          })
        }
        return new Response(JSON.stringify({ ativo: false }), { headers: { 'Content-Type': 'application/json' } })
      }),
    )
    renderPage()
    // O nome real fica no DOM (o uppercase é só CSS).
    expect(await screen.findByText('Barbearia Imperial')).toBeInTheDocument()
  })

  it('oferece o link "Esqueci minha senha" apontando para a recuperação do cliente', () => {
    stubFetch(true)
    renderPage()
    const link = screen.getByRole('link', { name: 'Esqueci minha senha' })
    expect(link).toHaveAttribute('href', '/recuperar-senha')
  })

  it('explica que o Google não foi associado à ficha existente e não abre sessão', () => {
    stubFetch(true)
    renderPage('/login?erro=google_conflito_conta')

    expect(screen.getByText('Não foi possível associar esta conta Google. Entre com e-mail ou telefone e senha, ou fale com a barbearia.')).toBeInTheDocument()
    expect(useAuthStore.getState().cliente).toBeNull()
    expect(useAuthStore.getState().clienteToken).toBeNull()
    expect(screen.getByLabelText('E-mail ou telefone')).toBeEnabled()
    expect(screen.getByRole('link', { name: 'Esqueci minha senha' })).toHaveAttribute('href', '/recuperar-senha')
  })

  it('mostra o erro do backend e não abre sessão quando a senha é inválida', async () => {
    stubFetch(false)
    const user = userEvent.setup()
    renderPage()

    await user.type(screen.getByLabelText('E-mail ou telefone'), 'x@y.com')
    await user.type(screen.getByLabelText('Senha'), 'errada')
    await user.click(screen.getByRole('button', { name: 'Entrar' }))

    expect(await screen.findByText('E-mail/telefone ou senha inválidos.')).toBeInTheDocument()
    expect(useAuthStore.getState().cliente).toBeNull()
  })

  it('retira a prova do fragmento e exige confirmação explícita sem persistir a prova', async () => {
    stubFetch(true)
    renderPage(vinculoPath)

    expect(screen.getByRole('button', { name: 'Confirmar vínculo com Google' })).toBeInTheDocument()
    expect(screen.getByText(/Já existe uma conta/)).toBeInTheDocument()
    expect(screen.getByText(/recupere sua senha e tente entrar com o Google novamente/i)).toBeInTheDocument()
    await waitFor(() => expect(screen.getByTestId('location')).toHaveTextContent('/login?erro=google_conflito_conta'))
    expect(screen.getByTestId('location')).not.toHaveTextContent(codigo)
    expect(localStorage.getItem('navalha-auth')).not.toContain(codigo)
    expect(JSON.stringify(useAuthStore.getState())).not.toContain(codigo)
    expect(sessionStorage.length).toBe(0)
    expect(useAuthStore.getState().clienteToken).toBeNull()
    expect(vi.mocked(fetch).mock.calls.some(([url]) => String(url).includes('/google/vincular'))).toBe(false)
  })

  it('confirma vínculo com senha, limpa cache, preserva outros contextos e segue o redirect', async () => {
    stubFetch(true)
    seedAuthState({ adminToken: 'admin-existente', platformToken: 'platform-existente' })
    const { client } = renderPage(`${vinculoPath.replace('#', '&redirect=%2Fagenda#')}`)
    client.setQueryData(['privado-anterior'], { segredo: true })
    const user = await preencherLogin()
    await user.click(screen.getByRole('button', { name: 'Confirmar vínculo com Google' }))

    await waitFor(() => expect(useAuthStore.getState().clienteToken).toBe('t1'))
    const request = vi.mocked(fetch).mock.calls.find(([url]) => String(url).endsWith('/api/auth/cliente/google/vincular'))
    expect(request).toBeDefined()
    expect(JSON.parse(String(request?.[1]?.body))).toEqual({ codigo, identificador: 'thiago.prado@gmail.com', password: 'senha1234' })
    expect(vi.mocked(fetch).mock.calls.some(([url]) => String(url).endsWith('/api/auth/cliente/login'))).toBe(false)
    expect(client.getQueryData(['privado-anterior'])).toBeUndefined()
    await waitFor(() => expect(screen.getByTestId('location')).toHaveTextContent('/agenda'))
    expect(useAuthStore.getState().adminToken).toBe('admin-existente')
    expect(useAuthStore.getState().platformToken).toBe('platform-existente')
    expect(localStorage.getItem('navalha-auth')).not.toContain(codigo)
    expect(localStorage.getItem('navalha-auth')).not.toContain('google_sub')
  })

  it('não abre sessão quando a confirmação recebe senha incorreta', async () => {
    stubFetch(false)
    renderPage(vinculoPath)
    const user = await preencherLogin()
    await user.click(screen.getByRole('button', { name: 'Confirmar vínculo com Google' }))
    expect(await screen.findByText('E-mail/telefone ou senha inválidos.')).toBeInTheDocument()
    expect(useAuthStore.getState().clienteToken).toBeNull()
  })

  it('não substitui uma sessão mais recente durante a confirmação', async () => {
    stubFetch(true)
    const original = vi.mocked(fetch).getMockImplementation()!
    let concluir!: (response: Response) => void
    vi.mocked(fetch).mockImplementation((...args) => String(args[0]).endsWith('/google/vincular')
      ? new Promise<Response>((resolve) => { concluir = resolve })
      : original(...args))
    const { client } = renderPage(vinculoPath)
    client.setQueryData(['sessao-recente'], { preservar: true })
    const user = await preencherLogin()
    await user.click(screen.getByRole('button', { name: 'Confirmar vínculo com Google' }))
    await act(async () => {
      await useAuthStore.getState().setCliente('mais-recente', { id: 'outro' } as never)
      concluir(new Response(JSON.stringify({ token: 'antigo', cliente: { id: 'c1' } }), { headers: { 'Content-Type': 'application/json' } }))
    })
    expect(await screen.findByText('A sessão mudou. Atualize a tela para continuar.')).toBeInTheDocument()
    expect(useAuthStore.getState().clienteToken).toBe('mais-recente')
    expect(client.getQueryData(['sessao-recente'])).toEqual({ preservar: true })
    expect(screen.getByTestId('location')).toHaveTextContent('/login')
  })

  it('permite abandonar o vínculo e entrar pelo endpoint comum', async () => {
    stubFetch(true)
    renderPage(vinculoPath)
    const user = await preencherLogin()
    await user.click(screen.getByRole('button', { name: 'Entrar sem vincular' }))
    await user.click(screen.getByRole('button', { name: 'Entrar' }))
    await waitFor(() => expect(useAuthStore.getState().clienteToken).toBe('t1'))
    expect(vi.mocked(fetch).mock.calls.some(([url]) => String(url).endsWith('/api/auth/cliente/login'))).toBe(true)
    expect(vi.mocked(fetch).mock.calls.some(([url]) => String(url).endsWith('/google/vincular'))).toBe(false)
    await waitFor(() => expect(screen.getByTestId('location')).toHaveTextContent('/conta'))
  })

  it('ignora a resposta do vínculo após sair da tela sem instalar sessão ou limpar cache', async () => {
    stubFetch(true)
    const original = vi.mocked(fetch).getMockImplementation()!
    let concluir!: (response: Response) => void
    vi.mocked(fetch).mockImplementation((...args) => String(args[0]).endsWith('/google/vincular')
      ? new Promise<Response>((resolve) => { concluir = resolve })
      : original(...args))
    const { unmount, client } = renderPage(vinculoPath)
    client.setQueryData(['preservar'], 'cache')
    const user = await preencherLogin()
    await user.click(screen.getByRole('button', { name: 'Confirmar vínculo com Google' }))
    unmount()
    await act(async () => {
      concluir(new Response(JSON.stringify({ token: 'tardio', cliente: { id: 'c1' } }), { headers: { 'Content-Type': 'application/json' } }))
      await new Promise((resolve) => setTimeout(resolve, 0))
    })
    expect(useAuthStore.getState().clienteToken).toBeNull()
    expect(client.getQueryData(['preservar'])).toBe('cache')
  })

  it('preserva sessão e cache novos quando o vínculo aguarda um writer e perde o CAS', async () => {
    stubFetch(true)
    let liberar!: () => void
    const bloqueado = new Promise<void>((resolve) => { liberar = resolve })
    const commit = vi.fn(async (...args: Parameters<typeof setClienteOriginal>) => {
      await bloqueado
      return setClienteOriginal(...args)
    })
    useAuthStore.setState({ setCliente: commit })
    const { client } = renderPage(vinculoPath)
    client.setQueryData(['preservar'], 'cache')
    const user = await preencherLogin()
    await user.click(screen.getByRole('button', { name: 'Confirmar vínculo com Google' }))
    await waitFor(() => expect(commit).toHaveBeenCalledOnce())
    await act(async () => {
      await setClienteOriginal('mais-recente', { id: 'outro' } as never)
      liberar()
      await commit.mock.results[0].value
      await new Promise((resolve) => setTimeout(resolve, 0))
    })
    expect(await screen.findByText('A sessão mudou. Entre novamente.')).toBeInTheDocument()
    expect(useAuthStore.getState().clienteToken).toBe('mais-recente')
    expect(client.getQueryData(['preservar'])).toBe('cache')
    expect(screen.getByTestId('location')).toHaveTextContent('/login')
  })

  it('cancela a instalação se sair da tela enquanto aguarda o writer', async () => {
    stubFetch(true)
    let liberar!: () => void
    const bloqueado = new Promise<void>((resolve) => { liberar = resolve })
    const commit = vi.fn(async (...args: Parameters<typeof setClienteOriginal>) => {
      await bloqueado
      return setClienteOriginal(...args)
    })
    useAuthStore.setState({ setCliente: commit })
    const { client, unmount } = renderPage(vinculoPath)
    client.setQueryData(['preservar'], 'cache')
    const user = await preencherLogin()
    await user.click(screen.getByRole('button', { name: 'Confirmar vínculo com Google' }))
    await waitFor(() => expect(commit).toHaveBeenCalledOnce())
    unmount()
    await act(async () => {
      liberar()
      await bloqueado
      await new Promise((resolve) => setTimeout(resolve, 0))
    })
    expect(useAuthStore.getState().clienteToken).toBeNull()
    expect(client.getQueryData(['preservar'])).toBe('cache')
  })

  it.each(['curto', 'A'.repeat(49)])('ignora prova inválida %s e mantém login comum', (prova) => {
    stubFetch(true)
    renderPage(`/login?erro=google_conflito_conta#vinculo=${prova}`)
    expect(screen.getByRole('button', { name: 'Entrar' })).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Confirmar vínculo com Google' })).not.toBeInTheDocument()
    expect(screen.getByTestId('location')).not.toHaveTextContent('#')
  })
})
