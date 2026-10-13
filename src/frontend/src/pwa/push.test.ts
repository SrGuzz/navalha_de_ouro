import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const h = vi.hoisted(() => ({
  apiGet: vi.fn(),
  apiPost: vi.fn(),
}))
vi.mock('@/lib/http', () => ({ apiGet: h.apiGet, apiPost: h.apiPost }))

interface InscricaoFalsa {
  endpoint: string
  toJSON: () => { endpoint: string; keys: Record<string, string> }
  unsubscribe: ReturnType<typeof vi.fn>
}

function inscricao(endpoint = 'https://push.example/1'): InscricaoFalsa {
  return { endpoint, toJSON: () => ({ endpoint, keys: { p256dh: 'p', auth: 'a' } }), unsubscribe: vi.fn().mockResolvedValue(true) }
}

let atual: InscricaoFalsa | null
let permissao: NotificationPermission
const subscribe = vi.fn()
const requestPermission = vi.fn()

async function carregar() {
  vi.resetModules()
  return import('./push')
}

beforeEach(() => {
  atual = null
  permissao = 'default'
  h.apiGet.mockResolvedValue({ ativo: true, chavePublica: 'AQID_-8' })
  h.apiPost.mockResolvedValue({ removida: true })
  subscribe.mockImplementation(async () => (atual = inscricao()))
  requestPermission.mockImplementation(async () => (permissao = 'granted'))
  const registro = { pushManager: { getSubscription: vi.fn(async () => atual), subscribe } }
  Object.defineProperty(navigator, 'serviceWorker', { configurable: true, value: { getRegistration: vi.fn(async () => registro) } })
  vi.stubGlobal('PushManager', function PushManager() {})
  vi.stubGlobal('Notification', {
    get permission() {
      return permissao
    },
    requestPermission,
  })
})

afterEach(() => {
  vi.unstubAllGlobals()
  Reflect.deleteProperty(navigator, 'serviceWorker')
  vi.clearAllMocks()
})

describe('notificações do app (push)', () => {
  it('converte a chave VAPID de base64url para bytes', async () => {
    const { base64UrlParaBytes } = await carregar()
    expect(Array.from(base64UrlParaBytes('AQID_-8'))).toEqual([1, 2, 3, 255, 239])
  })

  it('ativa: pede permissão, inscreve o aparelho e manda ao servidor', async () => {
    const push = await carregar()
    expect(await push.estadoDoPush()).toBe('inativo')

    expect(await push.ativarPush()).toBe('ativo')
    expect(subscribe).toHaveBeenCalledWith(expect.objectContaining({ userVisibleOnly: true }))
    expect(h.apiPost).toHaveBeenCalledWith('/api/push/inscricoes', { endpoint: 'https://push.example/1', keys: { p256dh: 'p', auth: 'a' } })
    expect(await push.estadoDoPush()).toBe('ativo')
  })

  it('permissão recusada fica bloqueada e não inscreve', async () => {
    requestPermission.mockImplementationOnce(async () => (permissao = 'denied'))
    const push = await carregar()

    expect(await push.ativarPush()).toBe('bloqueado')
    expect(subscribe).not.toHaveBeenCalled()
    expect(await push.estadoDoPush()).toBe('bloqueado')
  })

  it('servidor sem chaves: indisponível', async () => {
    h.apiGet.mockResolvedValue({ ativo: false, chavePublica: null })
    const push = await carregar()
    expect(await push.estadoDoPush()).toBe('indisponivel')
  })

  it('ao sair da conta só desinscreve o navegador se a inscrição era de quem saiu', async () => {
    const push = await carregar()
    const minha = inscricao()
    atual = minha

    h.apiPost.mockResolvedValueOnce({ removida: false })
    await push.encerrarPushDaSessao()
    expect(minha.unsubscribe).not.toHaveBeenCalled()

    await push.encerrarPushDaSessao()
    expect(h.apiPost).toHaveBeenLastCalledWith('/api/push/inscricoes/remover', { endpoint: 'https://push.example/1' })
    expect(minha.unsubscribe).toHaveBeenCalled()
  })

  it('falha de rede ao sair não impede o logout', async () => {
    const push = await carregar()
    atual = inscricao()
    h.apiPost.mockRejectedValueOnce(new Error('offline'))
    await expect(push.encerrarPushDaSessao()).resolves.toBeUndefined()
  })
})
