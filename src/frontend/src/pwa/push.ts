/**
 * Notificações do app (Web Push). O navegador cria o endereço de entrega com a
 * chave pública do servidor; o backend guarda a inscrição de quem está logado
 * (equipe ou cliente) e manda as notificações pela fila.
 *
 * Só funciona com o service worker da PWA registrado (build de produção). No
 * iPhone/iPad, só com o app instalado na Tela de Início (iOS 16.4+).
 */
import { apiGet, apiPost } from '@/lib/http'
import { isIosDevice, isStandaloneMode } from './platform'

export type EstadoPush =
  /** Navegador sem suporte, servidor sem chaves ou sem service worker: não mostra nada. */
  | 'indisponivel'
  /** iPhone/iPad fora do app instalado: precisa instalar primeiro. */
  | 'instalar-ios'
  /** A pessoa recusou; só reativa pelas configurações do navegador. */
  | 'bloqueado'
  | 'ativo'
  | 'inativo'

interface ChavePush {
  ativo: boolean
  chavePublica: string | null
}

function temApiDePush(): boolean {
  return typeof window !== 'undefined' && 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window
}

async function registro(): Promise<ServiceWorkerRegistration | null> {
  if (!('serviceWorker' in navigator)) return null
  return (await navigator.serviceWorker.getRegistration()) ?? null
}

let chaveEmCache: Promise<ChavePush> | null = null
function chave(): Promise<ChavePush> {
  chaveEmCache ??= apiGet<ChavePush>('/api/push/chave').catch((e) => {
    chaveEmCache = null
    throw e
  })
  return chaveEmCache
}

/** Base64url (formato da chave VAPID) → bytes, como o PushManager pede. */
export function base64UrlParaBytes(base64Url: string): Uint8Array<ArrayBuffer> {
  const base64 = (base64Url + '='.repeat((4 - (base64Url.length % 4)) % 4)).replace(/-/g, '+').replace(/_/g, '/')
  const bruto = atob(base64)
  const bytes = new Uint8Array(new ArrayBuffer(bruto.length))
  for (let i = 0; i < bruto.length; i++) bytes[i] = bruto.charCodeAt(i)
  return bytes
}

export async function estadoDoPush(): Promise<EstadoPush> {
  if (typeof window === 'undefined') return 'indisponivel'
  if (!temApiDePush()) {
    return isIosDevice(navigator) && !isStandaloneMode(window) ? 'instalar-ios' : 'indisponivel'
  }
  const [reg, servidor] = await Promise.all([registro(), chave().catch(() => null)])
  if (!reg || !servidor?.ativo) return 'indisponivel'
  if (Notification.permission === 'denied') return 'bloqueado'
  const inscricao = await reg.pushManager.getSubscription()
  return inscricao && Notification.permission === 'granted' ? 'ativo' : 'inativo'
}

/**
 * Pede a permissão (precisa vir de um toque da pessoa), inscreve o aparelho e
 * avisa o servidor. Devolve o estado final.
 */
export async function ativarPush(): Promise<EstadoPush> {
  const reg = await registro()
  const servidor = await chave()
  if (!reg || !servidor.ativo || !servidor.chavePublica) return 'indisponivel'

  const permissao = await Notification.requestPermission()
  if (permissao === 'denied') return 'bloqueado'
  if (permissao !== 'granted') return 'inativo'

  const inscricao =
    (await reg.pushManager.getSubscription()) ??
    (await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: base64UrlParaBytes(servidor.chavePublica) }))
  const { endpoint, keys } = inscricao.toJSON()
  await apiPost('/api/push/inscricoes', { endpoint, keys })
  return 'ativo'
}

/** Para de receber neste aparelho (servidor e navegador). */
export async function desativarPush(): Promise<EstadoPush> {
  const inscricao = await (await registro())?.pushManager.getSubscription()
  if (inscricao) {
    await apiPost('/api/push/inscricoes/remover', { endpoint: inscricao.endpoint })
    await inscricao.unsubscribe()
  }
  return 'inativo'
}

/**
 * Ao sair da conta: tira a inscrição de quem está saindo, para o aparelho não
 * continuar recebendo avisos dessa pessoa. O navegador só é desinscrito se a
 * inscrição era dela (o aparelho pode estar ativado por outra conta). Nunca
 * impede o logout.
 */
export async function encerrarPushDaSessao(token?: string | null): Promise<void> {
  try {
    if (!temApiDePush()) return
    const inscricao = await (await registro())?.pushManager.getSubscription()
    if (!inscricao) return
    const { removida } = token === undefined
      ? await apiPost<{ removida: boolean }>('/api/push/inscricoes/remover', { endpoint: inscricao.endpoint })
      : token ? await fetch(`${import.meta.env.VITE_API_URL ?? ''}/api/push/inscricoes/remover`, {
        method: 'POST', credentials: 'omit', headers: { Authorization: `Bearer ${token}`, Accept: 'application/json', 'Content-Type': 'application/json' }, body: JSON.stringify({ endpoint: inscricao.endpoint }),
      }).then(async (r) => r.ok ? r.json() as Promise<{removida: boolean}> : { removida: false }) : { removida: false }
    if (removida) await inscricao.unsubscribe()
  } catch {
    // Sem rede ou sessão já expirada: o servidor apaga a inscrição quando o envio falhar.
  }
}
