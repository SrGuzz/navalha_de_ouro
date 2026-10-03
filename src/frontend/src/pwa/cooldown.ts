/**
 * "Agora não" no convite de instalação: some por um tempo. O localStorage já é
 * separado por origem, então cada barbearia (subdomínio) tem o próprio prazo.
 */

const CHAVE = 'pwa:convite-instalacao-dispensado-em'
export const COOLDOWN_MS = 14 * 24 * 60 * 60 * 1000

function storage(): Storage | null {
  try {
    return typeof window !== 'undefined' ? window.localStorage : null
  } catch {
    return null
  }
}

export function conviteEmCooldown(agora = Date.now(), s: Storage | null = storage()): boolean {
  try {
    const valor = Number(s?.getItem(CHAVE))
    return Number.isFinite(valor) && valor > 0 && agora - valor < COOLDOWN_MS
  } catch {
    return false
  }
}

export function dispensarConvite(agora = Date.now(), s: Storage | null = storage()): void {
  try {
    s?.setItem(CHAVE, String(agora))
  } catch {
    // modo privado / storage bloqueado: só não lembra a escolha
  }
}
