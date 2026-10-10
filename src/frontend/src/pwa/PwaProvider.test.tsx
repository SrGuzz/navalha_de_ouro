import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { PwaProvider } from './PwaProvider'
import { InstallAppButton } from './InstallAppButton'
import { InstallBanner } from './InstallBanner'
import { UpdatePrompt } from './UpdatePrompt'
import { OfflineIndicator } from './OfflineIndicator'
import { setCurrentPath } from './route-store'

const h = vi.hoisted(() => ({
  apex: false,
  plataforma: false,
  registrado: false,
  onNovaVersao: null as null | (() => void),
  atualizar: vi.fn(async () => {}),
}))

vi.mock('@/lib/domain', () => ({
  isApexDomain: () => h.apex,
  isPlatformDomain: () => h.plataforma,
}))

vi.mock('./register', () => ({
  pwaHabilitadaNoBuild: () => true,
  registrarServiceWorker: async (eventos: { onNovaVersao: () => void }) => {
    h.registrado = true
    h.onNovaVersao = eventos.onNovaVersao
    return h.atualizar
  },
}))

vi.mock('@/features/configuracoes/api', () => ({
  useBarbearia: (habilitado = true) => ({ data: habilitado ? { nome: 'Barbearia Teste' } : undefined }),
}))

const UA_PADRAO = navigator.userAgent
const UA_IPHONE =
  'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1'

function definirUserAgent(ua: string) {
  Object.defineProperty(window.navigator, 'userAgent', { value: ua, configurable: true })
}

function definirStandalone(ativo: boolean) {
  vi.stubGlobal('matchMedia', (q: string) => ({
    matches: ativo && q.includes('standalone'),
    media: q,
    addEventListener: () => {},
    removeEventListener: () => {},
  }))
}

function definirOnline(online: boolean) {
  Object.defineProperty(window.navigator, 'onLine', { value: online, configurable: true })
}

function eventoInstalavel(outcome: 'accepted' | 'dismissed' = 'accepted') {
  const evento = new Event('beforeinstallprompt', { cancelable: true }) as Event & {
    prompt: ReturnType<typeof vi.fn>
    userChoice: Promise<{ outcome: string; platform: string }>
  }
  evento.prompt = vi.fn(async () => {})
  evento.userChoice = Promise.resolve({ outcome, platform: 'web' })
  return evento
}

function renderPwa() {
  return render(
    <PwaProvider>
      <InstallAppButton />
      <InstallBanner />
      <UpdatePrompt />
      <OfflineIndicator />
    </PwaProvider>,
  )
}

beforeEach(() => {
  h.apex = false
  h.plataforma = false
  h.registrado = false
  h.onNovaVersao = null
  h.atualizar.mockClear()
  localStorage.clear()
  definirUserAgent(UA_PADRAO)
  definirStandalone(false)
  definirOnline(true)
  setCurrentPath('/')
  document.head.querySelectorAll('link[rel="manifest"]').forEach((el) => el.remove())
})

afterEach(() => {
  vi.unstubAllGlobals()
  definirUserAgent(UA_PADRAO)
  definirOnline(true)
})

describe('PWA — instalação no Chromium', () => {
  it('captura beforeinstallprompt e só abre o prompt depois do clique', async () => {
    const user = userEvent.setup()
    renderPwa()
    expect(screen.queryByRole('button', { name: 'Instalar aplicativo' })).not.toBeInTheDocument()

    const evento = eventoInstalavel()
    act(() => {
      window.dispatchEvent(evento)
    })

    expect(evento.defaultPrevented).toBe(true) // o navegador não mostra o próprio mini-infobar
    expect(evento.prompt).not.toHaveBeenCalled() // nada automático
    await user.click(screen.getByRole('button', { name: 'Instalar aplicativo' }))
    expect(evento.prompt).toHaveBeenCalledTimes(1)
    await waitFor(() => expect(screen.queryByRole('button', { name: 'Instalar aplicativo' })).not.toBeInTheDocument())
  })

  it('appinstalled esconde a opção', () => {
    renderPwa()
    act(() => {
      window.dispatchEvent(eventoInstalavel())
    })
    expect(screen.getByRole('button', { name: 'Instalar aplicativo' })).toBeInTheDocument()

    act(() => {
      window.dispatchEvent(new Event('appinstalled'))
    })
    expect(screen.queryByRole('button', { name: 'Instalar aplicativo' })).not.toBeInTheDocument()
    expect(screen.queryByRole('region', { name: 'Instalar aplicativo' })).not.toBeInTheDocument()
  })

  it('em modo standalone (já instalado) nada de convite', () => {
    definirStandalone(true)
    renderPwa()
    act(() => {
      window.dispatchEvent(eventoInstalavel())
    })
    expect(screen.queryByRole('button', { name: 'Instalar aplicativo' })).not.toBeInTheDocument()
    expect(screen.queryByRole('region', { name: 'Instalar aplicativo' })).not.toBeInTheDocument()
  })
})

describe('PWA — iPhone/iPad', () => {
  it('mostra instruções manuais do Safari, sem prometer prompt automático', async () => {
    const user = userEvent.setup()
    definirUserAgent(UA_IPHONE)
    renderPwa()

    await user.click(screen.getByRole('button', { name: 'Instalar aplicativo' }))
    const dialogo = screen.getByRole('dialog', { name: 'Instalar no iPhone ou iPad' })
    expect(within(dialogo).getByText('Abra esta página no Safari.')).toBeInTheDocument()
    expect(within(dialogo).getByText(/Compartilhar/)).toBeInTheDocument()
    expect(within(dialogo).getByText(/Adicionar à Tela de Início/)).toBeInTheDocument()
    expect(within(dialogo).getByText(/Abrir como Web App/)).toBeInTheDocument()
    expect(within(dialogo).getByText(/não mostra um botão de instalação automático/)).toBeInTheDocument()
  })

  it('aberto pela Tela de Início (navigator.standalone) não mostra instruções', () => {
    definirUserAgent(UA_IPHONE)
    Object.defineProperty(window.navigator, 'standalone', { value: true, configurable: true })
    try {
      renderPwa()
      expect(screen.queryByRole('button', { name: 'Instalar aplicativo' })).not.toBeInTheDocument()
    } finally {
      Object.defineProperty(window.navigator, 'standalone', { value: undefined, configurable: true })
    }
  })
})

describe('PWA — convite discreto', () => {
  it('usa o nome da barbearia e "Agora não" respeita o cooldown por origem', async () => {
    const user = userEvent.setup()
    const { unmount } = renderPwa()
    act(() => {
      window.dispatchEvent(eventoInstalavel())
    })

    const convite = screen.getByRole('region', { name: 'Instalar aplicativo' })
    expect(within(convite).getByText(/app da Barbearia Teste/)).toBeInTheDocument()
    await user.click(within(convite).getByRole('button', { name: 'Agora não' }))
    expect(screen.queryByRole('region', { name: 'Instalar aplicativo' })).not.toBeInTheDocument()

    unmount()
    renderPwa()
    act(() => {
      window.dispatchEvent(eventoInstalavel())
    })
    // O botão permanente continua; o convite fica em cooldown.
    expect(screen.getByRole('button', { name: 'Instalar aplicativo' })).toBeInTheDocument()
    expect(screen.queryByRole('region', { name: 'Instalar aplicativo' })).not.toBeInTheDocument()
  })
})

describe('PWA — conexão', () => {
  it('avisa quando cai e quando volta', () => {
    renderPwa()
    expect(screen.queryByText(/sem conexão/i)).not.toBeInTheDocument()

    act(() => {
      definirOnline(false)
      window.dispatchEvent(new Event('offline'))
    })
    expect(screen.getByRole('status')).toHaveTextContent(/Você está sem conexão/)
    expect(screen.getByRole('status')).toHaveTextContent(/Agendamentos, pagamentos/)

    act(() => {
      definirOnline(true)
      window.dispatchEvent(new Event('online'))
    })
    expect(screen.getByRole('status')).toHaveTextContent('Conexão restabelecida.')
  })
})

describe('PWA — atualização no navegador', () => {
  it('sem aviso: a versão nova é ativada em silêncio, sem recarregar a página', async () => {
    renderPwa()
    await waitFor(() => expect(h.onNovaVersao).not.toBeNull())

    act(() => h.onNovaVersao!())
    expect(screen.queryByText('Nova versão disponível')).not.toBeInTheDocument()
    await waitFor(() => expect(h.atualizar).toHaveBeenCalledWith(false))
  })
})

describe('PWA — atualização no app instalado', () => {
  beforeEach(() => definirStandalone(true))

  it('avisa da nova versão sem recarregar e só atualiza após confirmação', async () => {
    const user = userEvent.setup()
    renderPwa()
    await waitFor(() => expect(h.onNovaVersao).not.toBeNull())

    act(() => h.onNovaVersao!())
    expect(screen.getByText('Nova versão disponível')).toBeInTheDocument()
    expect(h.atualizar).not.toHaveBeenCalled()

    await user.click(screen.getByRole('button', { name: 'Atualizar agora' }))
    expect(h.atualizar).toHaveBeenCalledWith(true)
  })

  it('não interrompe agendamento/pagamento: o aviso espera o fim do fluxo', async () => {
    renderPwa()
    await waitFor(() => expect(h.onNovaVersao).not.toBeNull())

    act(() => setCurrentPath('/agendar/pix'))
    act(() => h.onNovaVersao!())
    expect(screen.queryByText('Nova versão disponível')).not.toBeInTheDocument()

    act(() => setCurrentPath('/assinar/plano-1'))
    expect(screen.queryByText('Nova versão disponível')).not.toBeInTheDocument()

    act(() => setCurrentPath('/'))
    expect(screen.getByText('Nova versão disponível')).toBeInTheDocument()
    expect(h.atualizar).not.toHaveBeenCalled()
  })

  it('"Depois" esconde o aviso sem atualizar', async () => {
    const user = userEvent.setup()
    renderPwa()
    await waitFor(() => expect(h.onNovaVersao).not.toBeNull())
    act(() => h.onNovaVersao!())

    await user.click(screen.getByRole('button', { name: 'Depois' }))
    expect(screen.queryByText('Nova versão disponível')).not.toBeInTheDocument()
    expect(h.atualizar).not.toHaveBeenCalled()
  })
})

describe('PWA — contexto por Host', () => {
  it('site institucional não oferece instalação nem registra service worker', async () => {
    h.apex = true
    definirUserAgent(UA_IPHONE)
    renderPwa()
    act(() => {
      window.dispatchEvent(eventoInstalavel())
    })

    expect(screen.queryByRole('button', { name: 'Instalar aplicativo' })).not.toBeInTheDocument()
    expect(screen.queryByRole('region', { name: 'Instalar aplicativo' })).not.toBeInTheDocument()
    expect(document.head.querySelector('link[rel="manifest"]')).toBeNull()
    await new Promise((r) => setTimeout(r, 0))
    expect(h.registrado).toBe(false)
  })

  it('barbearia: título, nome no iOS e manifesto do próprio Host', () => {
    renderPwa()
    expect(document.title).toBe('Barbearia Teste')
    expect(document.head.querySelector('meta[name="apple-mobile-web-app-title"]')).toHaveAttribute('content', 'Barbearia Teste')
    expect(document.head.querySelector('link[rel="manifest"]')).toHaveAttribute('href', '/manifest.webmanifest')
  })

  it('painel central tem identidade própria', () => {
    h.plataforma = true
    renderPwa()
    expect(document.title).toBe('AW Code — Administração')
    expect(document.head.querySelector('meta[name="apple-mobile-web-app-title"]')).toHaveAttribute('content', 'AW Admin')
  })
})
