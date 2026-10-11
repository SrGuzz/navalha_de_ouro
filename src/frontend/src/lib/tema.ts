/**
 * Aparência do site da barbearia: tema (escuro, claro ou automático) e cor de
 * destaque livre. A cor nunca é usada crua: cada papel (preenchimento, texto
 * sobre ele, destaque como texto, tom suave) é derivado dela e ajustado até
 * passar no contraste mínimo (WCAG: 4,5:1 para texto) contra todos os fundos
 * do tema — por isso qualquer cor escolhida continua legível.
 *
 * O tema escuro com o dourado padrão é o CSS de :root (nada é sobrescrito);
 * o tema claro e as outras cores viram variáveis CSS aplicadas no site.
 */

export type ModoTema = 'escuro' | 'claro'
export type TemaSite = ModoTema | 'automatico'

/** Dourado padrão da plataforma (--gold em :root). */
export const COR_PADRAO = '#c9a227'

/** Cores sugeridas na configuração (a cor continua livre). */
export const PALETA_SUGERIDA: { nome: string; cor: string }[] = [
  { nome: 'Dourado', cor: COR_PADRAO },
  { nome: 'Cobre', cor: '#c46b32' },
  { nome: 'Vermelho', cor: '#d64545' },
  { nome: 'Vinho', cor: '#9b2c4a' },
  { nome: 'Verde', cor: '#2f9e5f' },
  { nome: 'Azul', cor: '#2f6fe0' },
  { nome: 'Roxo', cor: '#8a4fd6' },
  { nome: 'Prata', cor: '#a7adb5' },
]

/** Texto mínimo (WCAG AA) e títulos claros/escuros. */
const MIN_TEXTO = 4.5
const MIN_TITULO = 7

/** Fundos de cada tema contra os quais o destaque precisa ser legível. */
export const FUNDOS: Record<ModoTema, string[]> = {
  escuro: ['#0b0b0b', '#101010', '#121212', '#161616', '#191919', '#1f1f1f'],
  claro: ['#e9e7e0', '#f4f3ee', '#f7f6f2', '#ffffff', '#f0eee8'],
}

/** Fundo principal do site em cada tema (barra do navegador/app). */
export const FUNDO_DO_SITE: Record<ModoTema, string> = { escuro: '#101010', claro: '#f7f6f2' }

/**
 * Superfícies, textos e estados do tema claro (o escuro é o :root do CSS).
 * Textos foram escolhidos para passar de 4,5:1 sobre todas as superfícies.
 */
export const TEMA_CLARO: Record<string, string> = {
  '--background': '#f4f3ee',
  '--surface-1': '#ffffff',
  '--surface-2': '#ffffff',
  '--surface-3': '#f0eee8',
  '--popover': '#ffffff',
  '--foreground': '#1d1c19',
  '--ink': '#141310',
  '--muted-2': '#625f57',
  '--faint': '#6b685f',
  '--muted-foreground': '#58564f',
  '--border': '#dfdcd3',
  '--input': '#d5d1c6',
  '--blue': '#2a5fc4',
  '--blue-soft': '#2552ab',
  '--green': '#1f7a4a',
  '--green-soft': '#1b6a41',
  '--red': '#b93a35',
  '--red-soft': '#a1302b',
  '--amber': '#8f5a0e',
  '--purple': '#7d38b3',
  '--site-backdrop': '#e9e7e0',
  '--site-surface': '#f7f6f2',
  '--site-line': '#e2dfd6',
  '--line-strong': '#c4bfb2',
  '--hero-a': '#efece4',
  '--hero-b': '#e8e4da',
  '--scrim': 'rgba(255, 255, 255, 0.78)',
  '--scrim-soft': 'rgba(255, 255, 255, 0.6)',
  '--highlight': 'rgba(0, 0, 0, 0.07)',
  '--highlight-soft': 'rgba(0, 0, 0, 0.04)',
  '--status-agendado-bg': '#eeeef1',
  '--status-agendado-border': '#9a9aa4',
  '--status-agendado-text': '#45454d',
  '--status-aguardando-bg': 'rgba(200, 118, 31, 0.13)',
  '--status-aguardando-border': '#c8761f',
  '--status-aguardando-text': '#7d4209',
  '--status-andamento-bg': 'rgba(42, 95, 196, 0.1)',
  '--status-andamento-border': '#2a5fc4',
  '--status-andamento-text': '#234fa3',
  '--status-concluido-bg': 'rgba(31, 122, 74, 0.1)',
  '--status-concluido-border': '#1f7a4a',
  '--status-concluido-text': '#1b6a41',
  '--status-cancelado-bg': 'rgba(120, 120, 128, 0.1)',
  '--status-cancelado-border': '#a4a4ac',
  '--status-cancelado-text': '#5a5a62',
  '--status-noshow-bg': 'rgba(185, 58, 53, 0.1)',
  '--status-noshow-border': '#b93a35',
  '--status-noshow-text': '#a1302b',
  '--status-bloqueio-bg': '#f0eee8',
  '--status-bloqueio-border': '#c4bfb2',
  '--status-bloqueio-text': '#625f57',
}

/**
 * O tema escuro de :root (index.css) em variáveis, para as mesmas chaves do
 * claro. Serve às prévias dentro do painel, que pode estar no claro ou com a
 * cor da barbearia: a prévia "escuro" não pode herdar o que o painel aplicou.
 * Um teste confere que bate com o CSS.
 */
export const TEMA_ESCURO: Record<string, string> = {
  '--background': '#101010',
  '--surface-1': '#161616',
  '--surface-2': '#191919',
  '--surface-3': '#1f1f1f',
  '--popover': '#1d1d1d',
  '--foreground': '#ececea',
  '--ink': '#f3eedf',
  '--muted-2': '#77776f',
  '--faint': '#6c6c72',
  '--muted-foreground': '#8d8d88',
  '--border': '#2e2e2e',
  '--input': '#2e2e2e',
  '--blue': '#5b8def',
  '--blue-soft': 'rgba(91, 141, 239, 0.13)',
  '--green': '#3fa96f',
  '--green-soft': '#7fcaa3',
  '--red': '#d9534f',
  '--red-soft': '#e79490',
  '--amber': '#e2a93b',
  '--purple': '#b36ae2',
  '--site-backdrop': '#0b0b0b',
  '--site-surface': '#121212',
  '--site-line': '#222222',
  '--line-strong': '#3a3a3a',
  '--hero-a': '#181613',
  '--hero-b': '#1d1a15',
  '--scrim': 'rgba(0, 0, 0, 0.4)',
  '--scrim-soft': 'rgba(0, 0, 0, 0.3)',
  '--highlight': 'rgba(255, 255, 255, 0.1)',
  '--highlight-soft': 'rgba(255, 255, 255, 0.05)',
  '--status-agendado-bg': '#26262a',
  '--status-agendado-border': '#63636d',
  '--status-agendado-text': '#c9c9cf',
  '--status-aguardando-bg': 'rgba(224, 145, 58, 0.13)',
  '--status-aguardando-border': '#e0913a',
  '--status-aguardando-text': '#edb583',
  '--status-andamento-bg': 'rgba(91, 141, 239, 0.13)',
  '--status-andamento-border': '#5b8def',
  '--status-andamento-text': '#9db9f2',
  '--status-concluido-bg': 'rgba(63, 169, 111, 0.12)',
  '--status-concluido-border': '#3fa96f',
  '--status-concluido-text': '#7fcaa3',
  '--status-cancelado-bg': 'rgba(120, 120, 128, 0.09)',
  '--status-cancelado-border': '#5a5a62',
  '--status-cancelado-text': '#8e8e98',
  '--status-noshow-bg': 'rgba(217, 83, 79, 0.12)',
  '--status-noshow-border': '#d9534f',
  '--status-noshow-text': '#e79490',
  '--status-bloqueio-bg': '#1c1c1c',
  '--status-bloqueio-border': '#3a3a3a',
  '--status-bloqueio-text': '#77776f',
}

/** Variáveis de texto do tema claro (verificadas contra os fundos nos testes). */
export const TEXTOS_DO_TEMA_CLARO = [
  '--foreground', '--ink', '--muted-2', '--faint', '--muted-foreground', '--blue-soft', '--green-soft', '--red-soft',
  '--amber', '--status-agendado-text', '--status-aguardando-text', '--status-andamento-text', '--status-concluido-text',
  '--status-cancelado-text', '--status-noshow-text', '--status-bloqueio-text',
]

/* ------------------------------ cor ------------------------------ */

type Rgb = [number, number, number]

/** "#abc" / "#aabbcc" (qualquer caixa) → "#aabbcc"; inválida → null. */
export function normalizarCor(cor: string | null | undefined): string | null {
  const m = /^#?([0-9a-f]{3}|[0-9a-f]{6})$/i.exec((cor ?? '').trim())
  if (!m) return null
  const h = m[1].length === 3 ? m[1].replace(/./g, (c) => c + c) : m[1]
  return `#${h.toLowerCase()}`
}

function rgb(hex: string): Rgb {
  const h = (normalizarCor(hex) ?? '#000000').slice(1)
  return [0, 2, 4].map((i) => parseInt(h.slice(i, i + 2), 16)) as Rgb
}

function hex([r, g, b]: Rgb): string {
  return `#${[r, g, b].map((v) => Math.round(Math.min(255, Math.max(0, v))).toString(16).padStart(2, '0')).join('')}`
}

function luminancia(cor: string): number {
  const [r, g, b] = rgb(cor).map((v) => {
    const c = v / 255
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4
  })
  return 0.2126 * r + 0.7152 * g + 0.0722 * b
}

/** Contraste WCAG entre duas cores (1 a 21). */
export function contraste(a: string, b: string): number {
  const [x, y] = [luminancia(a), luminancia(b)].sort((m, n) => n - m)
  return (x + 0.05) / (y + 0.05)
}

function paraHsl([r, g, b]: Rgb): [number, number, number] {
  const [rr, gg, bb] = [r / 255, g / 255, b / 255]
  const max = Math.max(rr, gg, bb)
  const min = Math.min(rr, gg, bb)
  const l = (max + min) / 2
  if (max === min) return [0, 0, l]
  const d = max - min
  const s = l > 0.5 ? d / (2 - max - min) : d / (max + min)
  const h =
    max === rr ? ((gg - bb) / d + (gg < bb ? 6 : 0)) / 6 : max === gg ? ((bb - rr) / d + 2) / 6 : ((rr - gg) / d + 4) / 6
  return [h, s, l]
}

function deHsl([h, s, l]: [number, number, number]): Rgb {
  if (s === 0) return [l * 255, l * 255, l * 255]
  const q = l < 0.5 ? l * (1 + s) : l + s - l * s
  const p = 2 * l - q
  const canal = (t: number) => {
    const tt = t < 0 ? t + 1 : t > 1 ? t - 1 : t
    if (tt < 1 / 6) return p + (q - p) * 6 * tt
    if (tt < 1 / 2) return q
    if (tt < 2 / 3) return p + (q - p) * (2 / 3 - tt) * 6
    return p
  }
  return [canal(h + 1 / 3) * 255, canal(h) * 255, canal(h - 1 / 3) * 255]
}

/** Clareia (+) ou escurece (−) em pontos de luminosidade HSL. */
function luz(cor: string, delta: number): string {
  const [h, s, l] = paraHsl(rgb(cor))
  return hex(deHsl([h, s, Math.min(1, Math.max(0, l + delta / 100))]))
}

/** Mistura `b` em `a` na proporção `peso` (0 = a, 1 = b). */
function misturar(a: string, b: string, peso: number): string {
  const [x, y] = [rgb(a), rgb(b)]
  return hex([0, 1, 2].map((i) => x[i] + (y[i] - x[i]) * peso) as Rgb)
}

function rgba(cor: string, alfa: number): string {
  const [r, g, b] = rgb(cor)
  return `rgba(${r}, ${g}, ${b}, ${alfa})`
}

/** Clareia (escuro) ou escurece (claro) até `ok` — no limite chega ao branco/preto, que sempre passam. */
function ajustarAte(cor: string, modo: ModoTema, ok: (c: string) => boolean): string {
  let atual = cor
  for (let i = 0; i < 100 && !ok(atual); i++) atual = luz(atual, modo === 'escuro' ? 1 : -1)
  return ok(atual) ? atual : modo === 'escuro' ? '#ffffff' : '#000000'
}

function menorContraste(cor: string, modo: ModoTema, extras: string[] = []): number {
  return Math.min(...[...FUNDOS[modo], ...extras].map((f) => contraste(cor, f)))
}

/**
 * Faixas diagonais do topo do site no tom da cor escolhida: mesmo matiz, pouca
 * saturação e a luminosidade de sempre (o dourado padrão dá #181613/#1d1a15 no
 * escuro), para o que fica por cima continuar legível.
 */
function faixasDoTopo(cor: string, modo: ModoTema): [string, string] {
  const [h, s] = paraHsl(rgb(cor))
  return modo === 'escuro'
    ? [hex(deHsl([h, Math.min(s, 0.16), 0.084])), hex(deHsl([h, Math.min(s, 0.2), 0.098]))]
    : [hex(deHsl([h, Math.min(s, 0.3), 0.92])), hex(deHsl([h, Math.min(s, 0.34), 0.885]))]
}

/* --------------------------- derivação --------------------------- */

export interface PaletaDoSite {
  /** Variáveis CSS a aplicar (vazio = o visual padrão do CSS). */
  vars: Record<string, string>
  /** A cor que de fato aparece (ajustada para ficar legível). */
  corAplicada: string
  /** O tom foi ajustado em relação ao escolhido. */
  ajustada: boolean
}

/** Papéis da cor de destaque derivados para o tema. */
export function derivarDestaque(cor: string, modo: ModoTema): { vars: Record<string, string>; corAplicada: string } {
  const base = normalizarCor(cor) ?? COR_PADRAO
  // As faixas do topo seguem o matiz da cor e entram na conta dos fundos.
  const faixas = faixasDoTopo(base, modo)
  // Destaque legível como TEXTO sobre todos os fundos — e, portanto, também
  // como preenchimento de botão/selecionado.
  const destaque = ajustarAte(base, modo, (c) => menorContraste(c, modo, faixas) >= MIN_TEXTO)
  // Texto sobre o destaque: o oposto do fundo (escuro no tema escuro, branco no claro).
  const sobre = [modo === 'escuro' ? '#141310' : '#ffffff', modo === 'escuro' ? '#ffffff' : '#141310'].sort(
    (a, b) => contraste(destaque, b) - contraste(destaque, a),
  )[0]
  const hover = luz(destaque, modo === 'escuro' ? 6 : -6)
  const titulo = ajustarAte(misturar(destaque, modo === 'escuro' ? '#ffffff' : '#000000', modo === 'escuro' ? 0.7 : 0.55), modo, (c) => menorContraste(c, modo, faixas) >= MIN_TITULO)
  const suave = ajustarAte(misturar(destaque, modo === 'escuro' ? '#8d8d88' : '#58564f', 0.45), modo, (c) => menorContraste(c, modo, faixas) >= MIN_TEXTO)
  const fundoBase = modo === 'escuro' ? '#101010' : '#ffffff'

  return {
    corAplicada: destaque,
    vars: {
      '--gold': destaque,
      '--gold-hover': hover,
      '--gold-soft': rgba(destaque, modo === 'escuro' ? 0.08 : 0.1),
      '--gold-text': suave,
      '--ink-gold': titulo,
      '--primary': destaque,
      '--primary-foreground': sobre,
      '--ring': destaque,
      '--accent': misturar(fundoBase, destaque, 0.08),
      '--accent-foreground': titulo,
      '--status-confirmado-bg': rgba(destaque, 0.13),
      '--status-confirmado-border': destaque,
      '--status-confirmado-text': titulo,
      '--hero-a': faixas[0],
      '--hero-b': faixas[1],
    },
  }
}

/** Tudo o que o site precisa para um tema + cor. Escuro + dourado = nada a sobrescrever. */
export function paletaDoSite(modo: ModoTema, cor?: string | null): PaletaDoSite {
  const base = normalizarCor(cor) ?? COR_PADRAO
  if (modo === 'escuro' && base === COR_PADRAO) return { vars: {}, corAplicada: COR_PADRAO, ajustada: false }

  const destaque = derivarDestaque(base, modo)
  return {
    vars: { ...(modo === 'claro' ? TEMA_CLARO : {}), ...destaque.vars },
    corAplicada: destaque.corAplicada,
    ajustada: destaque.corAplicada !== base,
  }
}

/**
 * Tema + cor com todas as variáveis explícitas (fundos, textos e destaque),
 * sem depender do que está aplicado na página — para prévias.
 */
export function paletaCompleta(modo: ModoTema, cor?: string | null): Record<string, string> {
  return { ...(modo === 'claro' ? TEMA_CLARO : TEMA_ESCURO), ...derivarDestaque(normalizarCor(cor) ?? COR_PADRAO, modo).vars }
}

/** Tema que vale agora: "automático" segue a preferência do aparelho do visitante. */
export function modoDoTema(tema: TemaSite | null | undefined, prefereClaro: boolean): ModoTema {
  if (tema === 'claro') return 'claro'
  if (tema === 'automatico') return prefereClaro ? 'claro' : 'escuro'
  return 'escuro'
}
