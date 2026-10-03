import { describe, expect, it } from 'vitest'
import { conviteEmCooldown, COOLDOWN_MS, dispensarConvite } from './cooldown'
import { isIosDevice, isStandaloneMode } from './platform'

const UA = {
  iphone: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1',
  ipadAntigo: 'Mozilla/5.0 (iPad; CPU OS 15_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/15.0 Mobile/15E148 Safari/604.1',
  ipadOs: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Safari/605.1.15',
  mac: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Safari/605.1.15',
  android: 'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0 Mobile Safari/537.36',
}

describe('detecção de iPhone/iPad', () => {
  it('reconhece iPhone e iPad', () => {
    expect(isIosDevice({ userAgent: UA.iphone })).toBe(true)
    expect(isIosDevice({ userAgent: UA.ipadAntigo })).toBe(true)
  })

  it('reconhece iPadOS que se apresenta como Mac (tem toque)', () => {
    expect(isIosDevice({ userAgent: UA.ipadOs, maxTouchPoints: 5 })).toBe(true)
  })

  it('não confunde Mac de verdade nem Android', () => {
    expect(isIosDevice({ userAgent: UA.mac, maxTouchPoints: 0 })).toBe(false)
    expect(isIosDevice({ userAgent: UA.android, maxTouchPoints: 5 })).toBe(false)
  })
})

describe('detecção de modo instalado', () => {
  const janela = (modos: string[], standalone?: boolean) => ({
    navigator: { userAgent: UA.android, standalone },
    matchMedia: (q: string) => ({ matches: modos.some((m) => q.includes(m)) }),
  })

  it('display-mode standalone indica app instalado', () => {
    expect(isStandaloneMode(janela(['standalone']))).toBe(true)
  })

  it('navigator.standalone (iOS) indica app instalado', () => {
    expect(isStandaloneMode(janela([], true))).toBe(true)
  })

  it('aba comum do navegador não é standalone', () => {
    expect(isStandaloneMode(janela(['browser']))).toBe(false)
    expect(isStandaloneMode({ navigator: { userAgent: UA.android } })).toBe(false)
  })
})

describe('cooldown do convite de instalação', () => {
  function storage(): Storage {
    const dados = new Map<string, string>()
    return {
      getItem: (k) => dados.get(k) ?? null,
      setItem: (k, v) => void dados.set(k, v),
      removeItem: (k) => void dados.delete(k),
      clear: () => dados.clear(),
      key: () => null,
      length: 0,
    }
  }

  it('fica oculto durante o prazo e volta depois dele', () => {
    const s = storage()
    const agora = 1_700_000_000_000
    expect(conviteEmCooldown(agora, s)).toBe(false)
    dispensarConvite(agora, s)
    expect(conviteEmCooldown(agora + 1000, s)).toBe(true)
    expect(conviteEmCooldown(agora + COOLDOWN_MS + 1, s)).toBe(false)
  })

  it('sem storage disponível nunca quebra', () => {
    expect(conviteEmCooldown(Date.now(), null)).toBe(false)
    expect(() => dispensarConvite(Date.now(), null)).not.toThrow()
  })
})
