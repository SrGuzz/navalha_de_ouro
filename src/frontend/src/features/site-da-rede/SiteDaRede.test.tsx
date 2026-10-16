import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { QueryClientProvider } from '@tanstack/react-query'
import { RouterProvider, createMemoryRouter } from 'react-router-dom'
import type { DiretorioDaRede } from './api'
import { SiteDaRedeApp } from './SiteDaRedeApp'
import { desligarPwaDaRede } from './pwa'
import { criarQueryClientDaRede, rotasDoSiteDaRede } from './rotas'

// O diretório não pode tocar no app das barbearias: nada de barbearia, PWA ou sessão.
const h = vi.hoisted(() => ({ registrouSw: false }))
vi.mock('@/features/configuracoes/api', () => ({
  useBarbearia: () => {
    throw new Error('useBarbearia não pode rodar no endereço da rede')
  },
}))
vi.mock('@/pwa/register', () => ({
  pwaHabilitadaNoBuild: () => true,
  registrarServiceWorker: async () => {
    h.registrouSw = true
    return null
  },
}))

type Resposta = { status?: number; body: unknown }
let respostas: Resposta[]
const chamadas: string[] = []

const diretorio = (extra: Partial<DiretorioDaRede> = {}): DiretorioDaRede => ({
  rede: { nome: 'Rede Premium', slug: 'rede-premium' },
  unidades: [
    { id: 'premium-centro', nome: 'Premium Centro', endereco: 'Av. Afonso Pena, 100 – Centro, Belo Horizonte', situacao: 'disponivel', url: 'https://premium-centro.awcode.com.br/' },
    { id: 'premium-sul', nome: 'Premium Sul', endereco: null, situacao: 'em_breve', url: null },
  ],
  ...extra,
})

beforeEach(() => {
  chamadas.length = 0
  h.registrouSw = false
  respostas = [{ body: diretorio() }]
  vi.stubGlobal(
    'fetch',
    vi.fn(async (entrada: RequestInfo | URL) => {
      chamadas.push(String(entrada))
      const { status = 200, body } = respostas.length > 1 ? respostas.shift()! : respostas[0]
      return new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } })
    }),
  )
})

afterEach(() => {
  vi.unstubAllGlobals()
  document.head.innerHTML = ''
  document.title = ''
})

function abrir(caminho = '/') {
  const router = createMemoryRouter(rotasDoSiteDaRede, { initialEntries: [caminho] })
  render(
    <QueryClientProvider client={criarQueryClientDaRede()}>
      <RouterProvider router={router} />
    </QueryClientProvider>,
  )
  return router
}

describe('diretório da rede', () => {
  it('mostra carregando e depois a rede com as unidades, na ordem do servidor', async () => {
    abrir()
    expect(screen.getByLabelText('Carregando unidades')).toHaveAttribute('aria-busy', 'true')

    expect(await screen.findByRole('heading', { level: 1, name: 'Rede Premium' })).toBeInTheDocument()
    const itens = within(screen.getByRole('list', { name: 'Unidades' })).getAllByRole('listitem')
    expect(itens.map((li) => within(li).getByRole('heading').textContent)).toEqual(['Premium Centro', 'Premium Sul'])
    expect(chamadas).toEqual(['/api/rede'])
    await waitFor(() => expect(document.title).toBe('Rede Premium – Unidades'))
  })

  it('unidade disponível leva à URL do servidor, sem nada anexado', async () => {
    abrir()
    const centro = (await screen.findByRole('heading', { name: 'Premium Centro' })).closest('li')!
    const link = within(centro).getByRole('link', { name: /ver unidade/i })
    expect(link).toHaveAttribute('href', 'https://premium-centro.awcode.com.br/')
    expect(link).toHaveAttribute('rel', 'noopener')
    expect(within(centro).getByText(/Afonso Pena/)).toBeInTheDocument()
  })

  it('unidade em preparação aparece como "Em breve", sem link nem agendar', async () => {
    abrir()
    const sul = (await screen.findByRole('heading', { name: 'Premium Sul' })).closest('li')!
    expect(within(sul).getByText('Em breve')).toBeInTheDocument()
    expect(within(sul).queryByRole('link')).toBeNull()
    expect(within(sul).queryByRole('button')).toBeNull()
    // Nenhuma ação de agendar, entrar ou conta no endereço da rede.
    expect(screen.queryByRole('link', { name: /agendar|entrar|login|conta/i })).toBeNull()
  })

  it('rede sem unidades visíveis mostra o estado vazio', async () => {
    respostas = [{ body: diretorio({ unidades: [] }) }]
    abrir()
    expect(await screen.findByText('Nenhuma unidade disponível')).toBeInTheDocument()
    expect(screen.queryByRole('link')).toBeNull()
  })

  it('rede desativada/inexistente (404): indisponível, sem dados e sem tentar de novo', async () => {
    respostas = [{ status: 404, body: { message: 'Rede não encontrada.' } }]
    abrir()
    expect(await screen.findByText('Rede indisponível')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /tentar/i })).toBeNull()
    expect(chamadas).toHaveLength(1)
    await waitFor(() => expect(document.title).toBe('Rede indisponível'))
  })

  it('erro temporário mostra mensagem e "Tentar novamente" recupera', async () => {
    respostas = [{ status: 500, body: { message: 'Server Error' } }, { status: 500, body: {} }, { body: diretorio() }]
    abrir()
    const alerta = await screen.findByRole('alert', {}, { timeout: 5000 })
    expect(alerta).toHaveTextContent(/indisponível/i)
    expect(alerta).not.toHaveTextContent('Server Error')
    await userEvent.click(within(alerta).getByRole('button', { name: 'Tentar novamente' }))
    expect(await screen.findByRole('heading', { level: 1, name: 'Rede Premium' })).toBeInTheDocument()
  })

  it('nomes vindos do servidor são texto, nunca HTML', async () => {
    respostas = [
      {
        body: diretorio({
          rede: { nome: '<img src=x onerror=alert(1)>', slug: 'r' },
          unidades: [{ id: 'a', nome: '<script>alert(1)</script>', endereco: '<b>Rua</b>', situacao: 'em_breve', url: null }],
        }),
      },
    ]
    abrir()
    expect(await screen.findByRole('heading', { level: 1, name: '<img src=x onerror=alert(1)>' })).toBeInTheDocument()
    expect(screen.getByText('<script>alert(1)</script>')).toBeInTheDocument()
    expect(document.body.querySelector('img, script, b')).toBeNull()
  })

  it.each(['/agendar', '/login', '/admin', '/admin/login', '/platform', '/conta', '/cadastrar-barbearia', '/unidades/premium-centro'])(
    '%s no endereço da rede é 404, sem redirecionar nem abrir login/agenda',
    async (caminho) => {
      const router = abrir(caminho)
      expect(await screen.findByText('Página não encontrada')).toBeInTheDocument()
      expect(router.state.location.pathname).toBe(caminho)
      expect(screen.queryByRole('textbox')).toBeNull()
      expect(screen.queryByLabelText(/senha/i)).toBeNull()
      expect(screen.getByRole('link', { name: 'Ver unidades' })).toHaveAttribute('href', '/')
      await waitFor(() => expect(document.title).toBe('Página não encontrada | Rede Premium'))
      expect(chamadas.every((c) => c === '/api/rede')).toBe(true)
    },
  )
})

describe('sem PWA no endereço da rede', () => {
  it('desligarPwaDaRede tira manifesto/tags e desregistra service worker antigo', async () => {
    document.head.innerHTML =
      '<link rel="manifest" href="/manifest.webmanifest"><meta name="apple-mobile-web-app-capable" content="yes"><meta name="mobile-web-app-capable" content="yes">'
    const unregister = vi.fn(async () => true)
    Object.defineProperty(navigator, 'serviceWorker', {
      configurable: true,
      value: { getRegistrations: async () => [{ unregister }, { unregister }] },
    })
    desligarPwaDaRede()
    expect(document.head.querySelector('link[rel="manifest"], meta[name$="web-app-capable"]')).toBeNull()
    await waitFor(() => expect(unregister).toHaveBeenCalledTimes(2))
    Reflect.deleteProperty(navigator, 'serviceWorker')
  })

  it('SiteDaRedeApp monta o diretório sem registrar SW nem consultar a barbearia', async () => {
    window.history.replaceState(null, '', '/')
    render(<SiteDaRedeApp />)
    expect(await screen.findByRole('heading', { level: 1, name: 'Rede Premium' })).toBeInTheDocument()
    expect(h.registrouSw).toBe(false)
    expect(document.head.querySelector('link[rel="manifest"]')).toBeNull()
    expect(chamadas).toEqual(['/api/rede'])
  })
})
