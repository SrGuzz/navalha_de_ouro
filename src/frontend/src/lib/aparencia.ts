import { COR_PADRAO, FUNDO_DO_SITE, derivarDestaque, modoDoTema, paletaDoSite, type TemaSite } from './tema'

/** Aparência do site como o backend envia em GET /api/barbearia. */
export interface Aparencia {
  tema: TemaSite
  corDestaque: string | null
}

/** Onde a aparência vale: o site do cliente ou o painel da barbearia. */
export type LugarDaAparencia = 'site' | 'painel'

const CHAVES: Record<LugarDaAparencia, string> = { site: 'navalha-aparencia', painel: 'navalha-aparencia-painel' }

/** Rotas do site do cliente (onde o tema da barbearia vale). Painel e plataforma ficam no padrão. */
const PREFIXOS_DO_SITE = ['/servicos', '/planos', '/conta', '/agendamentos', '/agendar', '/assinar', '/login', '/cadastrar', '/recuperar-senha']

export function ehRotaDoSite(caminho: string): boolean {
  return caminho === '/' || PREFIXOS_DO_SITE.some((p) => caminho === p || caminho.startsWith(`${p}/`))
}

/** Painel da barbearia (inclui entrar/recuperar senha da equipe). A plataforma fica no padrão. */
export function ehRotaDoPainel(caminho: string): boolean {
  return caminho === '/admin' || caminho.startsWith('/admin/')
}

export function prefereClaro(): boolean {
  return typeof window !== 'undefined' && typeof window.matchMedia === 'function' && window.matchMedia('(prefers-color-scheme: light)').matches
}

let aplicadas: string[] = []

/**
 * Aplica tema + cor no documento (variáveis CSS, color-scheme e cor da barra do
 * navegador). No painel, o status "confirmado" da agenda fica sempre no dourado:
 * com a cor da barbearia ele poderia se confundir com "em andamento" (azul),
 * "concluído" (verde) ou "não compareceu" (vermelho).
 */
export function aplicarAparencia(aparencia: Aparencia, claro = prefereClaro(), lugar: LugarDaAparencia = 'site'): void {
  limparAparencia()
  const modo = modoDoTema(aparencia.tema, claro)
  const { vars: paleta } = paletaDoSite(modo, aparencia.corDestaque)
  const vars = { ...paleta }
  if (lugar === 'painel' && Object.keys(vars).length > 0) {
    const dourado = derivarDestaque(COR_PADRAO, modo).vars
    for (const nome of ['--status-confirmado-bg', '--status-confirmado-border', '--status-confirmado-text']) vars[nome] = dourado[nome]
  }
  const raiz = document.documentElement
  for (const [nome, valor] of Object.entries(vars)) raiz.style.setProperty(nome, valor)
  aplicadas = Object.keys(vars)
  raiz.dataset.tema = modo
  raiz.style.setProperty('color-scheme', modo === 'claro' ? 'light' : 'dark')
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content', FUNDO_DO_SITE[modo])
}

/** Volta ao visual padrão (ao sair do site para o painel, por exemplo). */
export function limparAparencia(): void {
  const raiz = document.documentElement
  for (const nome of aplicadas) raiz.style.removeProperty(nome)
  aplicadas = []
  delete raiz.dataset.tema
  raiz.style.removeProperty('color-scheme')
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content', FUNDO_DO_SITE.escuro)
}

/** Guarda a última aparência neste navegador (cada barbearia é uma origem) para abrir sem piscar. */
export function lembrarAparencia(aparencia: Aparencia, lugar: LugarDaAparencia = 'site'): void {
  try {
    localStorage.setItem(CHAVES[lugar], JSON.stringify(aparencia))
  } catch {
    // Armazenamento indisponível: o site só aplica o tema depois de carregar.
  }
}

export function aparenciaLembrada(lugar: LugarDaAparencia = 'site'): Aparencia | null {
  try {
    const salvo = JSON.parse(localStorage.getItem(CHAVES[lugar]) ?? 'null') as Partial<Aparencia> | null
    return salvo && typeof salvo.tema === 'string' ? { tema: salvo.tema as TemaSite, corDestaque: salvo.corDestaque ?? null } : null
  } catch {
    return null
  }
}

/** Antes do primeiro desenho: aplica a aparência lembrada do site ou do painel, conforme a página. */
export function aplicarAparenciaLembrada(caminho: string): void {
  const lugar: LugarDaAparencia | null = ehRotaDoSite(caminho) ? 'site' : ehRotaDoPainel(caminho) ? 'painel' : null
  const lembrada = lugar ? aparenciaLembrada(lugar) : null
  if (lugar && lembrada) aplicarAparencia(lembrada, prefereClaro(), lugar)
}
