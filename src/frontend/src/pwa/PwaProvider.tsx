import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore, type ReactNode } from 'react'
import { useBarbearia } from '@/features/configuracoes/api'
import { PwaContext, type ModoInstalacao, type PwaValor } from './context'
import { NOME_PLATAFORMA, aplicarHead, aplicarMarcaDaBarbearia, contextoAtual, contextoInstalavel } from './head'
import { isIosDevice, isStandaloneMode, type BeforeInstallPromptEvent } from './platform'
import { pwaHabilitadaNoBuild, registrarServiceWorker, type AtualizarSw } from './register'

function assinarConexao(avisar: () => void) {
  window.addEventListener('online', avisar)
  window.addEventListener('offline', avisar)
  return () => {
    window.removeEventListener('online', avisar)
    window.removeEventListener('offline', avisar)
  }
}

function useConexao(): boolean {
  return useSyncExternalStore(
    assinarConexao,
    () => (typeof navigator === 'undefined' ? true : navigator.onLine !== false),
    () => true,
  )
}

const CHAVE_RECARGA = 'navalha-recarga-versao'

/** Evita recarregar em laço se o chunk continuar faltando. */
function recarregouHaPouco(): boolean {
  try {
    return Date.now() - Number(sessionStorage.getItem(CHAVE_RECARGA) ?? 0) < 30_000
  } catch {
    return false
  }
}

function marcarRecarga(): void {
  try {
    sessionStorage.setItem(CHAVE_RECARGA, String(Date.now()))
  } catch {
    // sem armazenamento: recarrega mesmo assim (uma vez por falha)
  }
}

function assinarModoExibicao(avisar: () => void) {
  if (typeof window.matchMedia !== 'function') return () => {}
  const mql = window.matchMedia('(display-mode: standalone)')
  mql.addEventListener?.('change', avisar)
  return () => mql.removeEventListener?.('change', avisar)
}

function useStandalone(): boolean {
  return useSyncExternalStore(
    assinarModoExibicao,
    () => (typeof window === 'undefined' ? false : isStandaloneMode(window)),
    () => false,
  )
}

/**
 * Infraestrutura central da PWA: contexto do Host, instalação (Chromium e iOS),
 * modo instalado, conexão e aviso de nova versão. No site institucional (e no
 * diretório de rede, que nem chega a montar este provider) fica inerte — sem
 * service worker e sem convite de instalação.
 */
export function PwaProvider({ children }: { children: ReactNode }) {
  const contexto = useMemo(contextoAtual, [])
  const instalavel = contextoInstalavel(contexto)
  const online = useConexao()
  const standalone = useStandalone()
  const ios = useMemo(() => typeof navigator !== 'undefined' && isIosDevice(navigator), [])

  const [promptEvento, setPromptEvento] = useState<BeforeInstallPromptEvent | null>(null)
  const [instalado, setInstalado] = useState(false)
  const [novaVersao, setNovaVersao] = useState(false)
  const [atualizacaoAdiada, setAtualizacaoAdiada] = useState(false)
  const atualizarSw = useRef<AtualizarSw | null>(null)
  const versaoVeioDoSw = useRef(false)
  // No navegador comum não há aviso de atualização: a versão nova é ativada em
  // silêncio e vale no próximo carregamento. O aviso fica para o app instalado.
  const standaloneRef = useRef(standalone)
  standaloneRef.current = standalone
  const ativarEmSilencio = useRef(false)

  useEffect(() => {
    aplicarHead(contexto, pwaHabilitadaNoBuild())
  }, [contexto])

  // Nome real da barbearia no título e no ícone do iOS.
  const { data: barbearia } = useBarbearia(contexto === 'tenant')
  useEffect(() => {
    if (barbearia?.nome) aplicarMarcaDaBarbearia(barbearia.nome)
  }, [barbearia?.nome])

  // Chromium: guarda o evento e só abre o prompt num clique explícito.
  useEffect(() => {
    if (!instalavel) return
    const aoPoderInstalar = (e: Event) => {
      e.preventDefault()
      setPromptEvento(e as BeforeInstallPromptEvent)
    }
    const aoInstalar = () => {
      setInstalado(true)
      setPromptEvento(null)
    }
    window.addEventListener('beforeinstallprompt', aoPoderInstalar)
    window.addEventListener('appinstalled', aoInstalar)
    return () => {
      window.removeEventListener('beforeinstallprompt', aoPoderInstalar)
      window.removeEventListener('appinstalled', aoInstalar)
    }
  }, [instalavel])

  // Service worker (só em build e fora do site institucional).
  useEffect(() => {
    if (!instalavel || !pwaHabilitadaNoBuild()) return
    let ativo = true
    registrarServiceWorker({
      onNovaVersao: () => {
        if (!ativo) return
        versaoVeioDoSw.current = true
        if (!standaloneRef.current) {
          // Ativa o worker novo sem recarregar a página aberta.
          if (atualizarSw.current) void atualizarSw.current(false)
          else ativarEmSilencio.current = true
          return
        }
        setNovaVersao(true)
      },
    }).then((fn) => {
      atualizarSw.current = fn
      if (fn && ativarEmSilencio.current) {
        ativarEmSilencio.current = false
        void fn(false)
      }
    })
    return () => {
      ativo = false
    }
  }, [instalavel])

  // Deploy novo com a aba aberta: um chunk antigo pode não existir mais. Em vez
  // de quebrar a tela: no app instalado, oferece a atualização; no navegador,
  // recarrega uma vez para buscar a versão nova (a tela não abriria mesmo).
  useEffect(() => {
    const aoFalharChunk = (e: Event) => {
      e.preventDefault()
      if (standaloneRef.current) {
        setNovaVersao(true)
        return
      }
      if (recarregouHaPouco()) return
      marcarRecarga()
      window.location.reload()
    }
    window.addEventListener('vite:preloadError', aoFalharChunk)
    return () => window.removeEventListener('vite:preloadError', aoFalharChunk)
  }, [])

  const instalar = useCallback(async () => {
    if (!promptEvento) return 'unavailable' as const
    await promptEvento.prompt()
    const { outcome } = await promptEvento.userChoice
    // O evento só vale uma vez; o navegador dispara outro se voltar a ser elegível.
    setPromptEvento(null)
    if (outcome === 'accepted') setInstalado(true)
    return outcome
  }, [promptEvento])

  // Só roda depois de "Atualizar agora": ativa o worker em espera e recarrega.
  const atualizarAgora = useCallback(() => {
    if (versaoVeioDoSw.current && atualizarSw.current) {
      void atualizarSw.current(true)
      return
    }
    window.location.reload()
  }, [])

  const adiarAtualizacao = useCallback(() => setAtualizacaoAdiada(true), [])

  let modoInstalacao: ModoInstalacao = null
  if (instalavel && !standalone && !instalado) {
    if (promptEvento) modoInstalacao = 'prompt'
    else if (ios) modoInstalacao = 'ios'
  }

  const nomeBarbearia = barbearia?.nome?.trim() || null
  const valor: PwaValor = {
    contexto,
    nomeApp: contexto === 'platform' ? NOME_PLATAFORMA : contexto === 'tenant' ? nomeBarbearia : null,
    modoInstalacao,
    standalone,
    instalado,
    online,
    // Aviso só no app instalado (no navegador a versão nova entra sozinha).
    novaVersao: standalone && novaVersao && !atualizacaoAdiada,
    instalar,
    atualizarAgora,
    adiarAtualizacao,
  }

  return <PwaContext.Provider value={valor}>{children}</PwaContext.Provider>
}
