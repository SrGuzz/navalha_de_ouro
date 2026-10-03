/** Detecção de plataforma e de modo instalado (funções puras, testáveis). */

/** Evento do Chromium que permite oferecer a instalação por um botão próprio. */
export interface BeforeInstallPromptEvent extends Event {
  prompt(): Promise<void>
  readonly userChoice: Promise<{ outcome: 'accepted' | 'dismissed'; platform: string }>
}

export interface NavigatorLike {
  userAgent: string
  maxTouchPoints?: number
  /** Safari/iOS: true quando aberto pela Tela de Início. */
  standalone?: boolean
}

/** iPhone, iPod ou iPad (o iPadOS se apresenta como Mac, mas tem toque). */
export function isIosDevice(nav: NavigatorLike): boolean {
  if (/iPad|iPhone|iPod/.test(nav.userAgent)) return true
  return /Macintosh/.test(nav.userAgent) && (nav.maxTouchPoints ?? 0) > 1
}

export interface WindowLike {
  matchMedia?: (query: string) => { matches: boolean }
  navigator: NavigatorLike
}

/** A página está rodando como app instalado (janela própria)? */
export function isStandaloneMode(win: WindowLike): boolean {
  if (win.navigator.standalone === true) return true
  if (typeof win.matchMedia !== 'function') return false
  return ['standalone', 'fullscreen', 'minimal-ui', 'window-controls-overlay'].some(
    (modo) => win.matchMedia!(`(display-mode: ${modo})`).matches,
  )
}
