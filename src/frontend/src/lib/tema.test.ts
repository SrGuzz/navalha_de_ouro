import { readFileSync } from 'node:fs'
import { join } from 'node:path'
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
  TEMA_ESCURO,
  paletaCompleta,
} from './tema'

// Cores extremas e "difíceis" além da paleta: nenhuma pode gerar texto ilegível.
const CORES = [
  ...PALETA_SUGERIDA.map((p) => p.cor),
  '#ffffff', '#000000', '#ffff00', '#00ffff', '#ff00ff', '#ff0000', '#0000ff', '#00ff00',
  '#808080', '#1a1a1a', '#f5f5dc', '#0b1f4a', '#ffd700', '#7fffd4', '#3d2b1f', '#e6e6fa',
]
const MODOS: ModoTema[] = ['escuro', 'claro']

const menor = (cor: string, modo: ModoTema, extras: string[] = []) => Math.min(...[...FUNDOS[modo], ...extras].map((f) => contraste(cor, f)))

const SUPERFICIES_TEMA = ['--background', '--surface-1', '--surface-2', '--surface-3', '--popover', '--site-backdrop', '--site-surface'] as const
const TEXTOS_SECUNDARIOS = ['--muted-2', '--faint', '--muted-foreground'] as const

describe('cor de destaque: nunca ilegível', () => {
  for (const modo of MODOS) {
    for (const cor of CORES) {
      it(`${cor} no tema ${modo}`, () => {
        const { vars } = derivarDestaque(cor, modo)
        const faixas = [vars['--hero-a'], vars['--hero-b']]
        // Destaque usado como texto (★ 5,0, links) e como botão — também sobre as faixas do topo.
        expect(menor(vars['--gold'], modo, faixas)).toBeGreaterThanOrEqual(4.5)
        // Texto sobre o botão/dia selecionado.
        expect(contraste(vars['--primary-foreground'], vars['--gold'])).toBeGreaterThanOrEqual(4.5)
        // Títulos em tom de destaque e o texto suave.
        expect(menor(vars['--ink-gold'], modo, faixas)).toBeGreaterThanOrEqual(7)
        expect(menor(vars['--gold-text'], modo, faixas)).toBeGreaterThanOrEqual(4.5)
        // Textos do tema sobre as faixas do topo.
        const textoPrincipal = modo === 'escuro' ? '#f3eedf' : TEMA_CLARO['--ink']
        const textoSecundario = modo === 'escuro' ? '#8d8d88' : TEMA_CLARO['--muted-foreground']
        expect(Math.min(...faixas.map((f) => contraste(textoPrincipal, f)))).toBeGreaterThanOrEqual(7)
        expect(Math.min(...faixas.map((f) => contraste(textoSecundario, f)))).toBeGreaterThanOrEqual(4.5)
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

describe('contraste WCAG de textos secundários nas superfícies reais', () => {
  for (const [nome, tema] of [
    ['escuro', TEMA_ESCURO],
    ['claro', TEMA_CLARO],
  ] as const) {
    it(`mantém muted-2, faint, muted-foreground e bloqueio legíveis no tema ${nome}`, () => {
      const falhas: string[] = []

      for (const texto of TEXTOS_SECUNDARIOS) {
        for (const fundo of SUPERFICIES_TEMA) {
          const razao = contraste(tema[texto], tema[fundo])
          if (razao < 4.5) falhas.push(`${texto} sobre ${fundo}: ${razao.toFixed(4)}:1`)
        }
      }

      const bloqueio = contraste(tema['--status-bloqueio-text'], tema['--status-bloqueio-bg'])
      if (bloqueio < 4.5) falhas.push(`--status-bloqueio-text sobre --status-bloqueio-bg: ${bloqueio.toFixed(4)}:1`)

      expect(falhas, `falhas de contraste no tema ${nome}`).toEqual([])
    })
  }
})

describe('faixas do topo seguem a cor', () => {
  const canais = (hex: string) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16))

  it('verde no escuro: faixas esverdeadas, quase pretas como as de hoje', () => {
    const { vars } = derivarDestaque('#2f9e5f', 'escuro')
    for (const faixa of [vars['--hero-a'], vars['--hero-b']]) {
      const [r, g, b] = canais(faixa)
      expect(g).toBeGreaterThan(r)
      expect(g).toBeGreaterThan(b)
      expect(contraste(faixa, '#000000')).toBeLessThan(1.4)
    }
  })

  it('dourado reproduz as faixas atuais (diferença mínima)', () => {
    const { vars } = derivarDestaque(COR_PADRAO, 'escuro')
    expect(contraste(vars['--hero-a'], '#181613')).toBeLessThan(1.05)
    expect(contraste(vars['--hero-b'], '#1d1a15')).toBeLessThan(1.05)
  })

  it('cinza/prata dá faixas neutras', () => {
    const [r, g, b] = canais(derivarDestaque('#808080', 'escuro').vars['--hero-a'])
    expect(Math.max(r, g, b) - Math.min(r, g, b)).toBeLessThanOrEqual(1)
  })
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

describe('tema escuro explícito (prévias dentro do painel)', () => {
  it('tem as mesmas chaves do claro e os mesmos valores do :root do CSS', () => {
    expect(Object.keys(TEMA_ESCURO).sort()).toEqual(Object.keys(TEMA_CLARO).sort())
    const css = readFileSync(join(process.cwd(), 'src/index.css'), 'utf-8')
    const raiz = css.slice(css.indexOf(':root {'))
    for (const [nome, valor] of Object.entries(TEMA_ESCURO)) {
      const m = new RegExp(`(?:^|\\s)${nome}:\\s*([^;]+);`, 'm').exec(raiz)
      expect(m?.[1].trim(), nome).toBe(valor)
    }
  })

  it('paletaCompleta traz fundo, texto e destaque explícitos para o modo pedido', () => {
    const escuro = paletaCompleta('escuro', null)
    expect(escuro['--background']).toBe('#101010')
    expect(escuro['--gold']).toBeTruthy()
    const claro = paletaCompleta('claro', '#2f6fe0')
    expect(claro['--background']).toBe(TEMA_CLARO['--background'])
    expect(claro['--gold']).not.toBe(escuro['--gold'])
  })
})
