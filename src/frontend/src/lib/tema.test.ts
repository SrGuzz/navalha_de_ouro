import { describe, expect, it } from 'vitest'
import {
  COR_PADRAO,
  FUNDOS,
  PALETA_SUGERIDA,
  TEMA_CLARO,
  TEXTOS_DO_TEMA_CLARO,
  contraste,
  derivarDestaque,
  modoDoTema,
  normalizarCor,
  paletaDoSite,
  type ModoTema,
} from './tema'

// Cores extremas e "difíceis" além da paleta: nenhuma pode gerar texto ilegível.
const CORES = [
  ...PALETA_SUGERIDA.map((p) => p.cor),
  '#ffffff', '#000000', '#ffff00', '#00ffff', '#ff00ff', '#ff0000', '#0000ff', '#00ff00',
  '#808080', '#1a1a1a', '#f5f5dc', '#0b1f4a', '#ffd700', '#7fffd4', '#3d2b1f', '#e6e6fa',
]
const MODOS: ModoTema[] = ['escuro', 'claro']

const fundosDoModo = (modo: ModoTema) => FUNDOS[modo]
const menor = (cor: string, modo: ModoTema) => Math.min(...fundosDoModo(modo).map((f) => contraste(cor, f)))

describe('cor de destaque: nunca ilegível', () => {
  for (const modo of MODOS) {
    for (const cor of CORES) {
      it(`${cor} no tema ${modo}`, () => {
        const { vars } = derivarDestaque(cor, modo)
        // Destaque usado como texto (★ 5,0, links) e como botão.
        expect(menor(vars['--gold'], modo)).toBeGreaterThanOrEqual(4.5)
        // Texto sobre o botão/dia selecionado.
        expect(contraste(vars['--primary-foreground'], vars['--gold'])).toBeGreaterThanOrEqual(4.5)
        // Títulos em tom de destaque e o texto suave.
        expect(menor(vars['--ink-gold'], modo)).toBeGreaterThanOrEqual(7)
        expect(menor(vars['--gold-text'], modo)).toBeGreaterThanOrEqual(4.5)
        expect(menor(vars['--status-confirmado-text'], modo)).toBeGreaterThanOrEqual(4.5)
      })
    }
  }
})

describe('tema claro: textos legíveis em todas as superfícies', () => {
  for (const nome of TEXTOS_DO_TEMA_CLARO) {
    it(nome, () => {
      expect(menor(TEMA_CLARO[nome], 'claro')).toBeGreaterThanOrEqual(4.5)
    })
  }
})

describe('paletaDoSite', () => {
  it('escuro + dourado = visual padrão, sem sobrescrever nada', () => {
    expect(paletaDoSite('escuro', null)).toEqual({ vars: {}, corAplicada: COR_PADRAO, ajustada: false })
    expect(paletaDoSite('escuro', '#C9A227').vars).toEqual({})
  })

  it('cor que já é legível não é ajustada; a muito clara no tema claro é escurecida', () => {
    expect(paletaDoSite('escuro', '#2f9e5f').ajustada).toBe(false)
    const amarelo = paletaDoSite('claro', '#ffff00')
    expect(amarelo.ajustada).toBe(true)
    expect(amarelo.corAplicada).not.toBe('#ffff00')
  })

  it('tema claro inclui as superfícies claras', () => {
    expect(paletaDoSite('claro', COR_PADRAO).vars['--site-surface']).toBe('#f7f6f2')
  })
})

describe('apoio', () => {
  it('normaliza a cor', () => {
    expect(normalizarCor('ABC')).toBe('#aabbcc')
    expect(normalizarCor('#1E6FD9')).toBe('#1e6fd9')
    expect(normalizarCor('azul')).toBeNull()
  })

  it('automático segue o aparelho', () => {
    expect(modoDoTema('automatico', true)).toBe('claro')
    expect(modoDoTema('automatico', false)).toBe('escuro')
    expect(modoDoTema('claro', false)).toBe('claro')
    expect(modoDoTema(undefined, true)).toBe('escuro')
  })
})
