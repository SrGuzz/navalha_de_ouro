import { FUNDO_DO_SITE, modoDoTema, paletaDoSite, type TemaSite } from './tema'

/** Aparência do site como o backend envia em GET /api/barbearia. */
export interface Aparencia {
  tema: TemaSite
  corDestaque: string | null
}

const CHAVE = 'navalha-aparencia'

/** Rotas do site do cliente (onde o tema da barbearia vale). Painel e plataforma ficam no padrão. */
const PREFIXOS_DO_SITE = ['/servicos', '/planos', '/conta', '/agendamentos', '/agendar', '/assinar', '/login', '/cadastrar', '/recuperar-senha']

export function ehRotaDoSite(caminho: string): boolean {
  return caminho === '/' || PREFIXOS_DO_SITE.some((p) => caminho === p || caminho.startsWith(`${p}/`))
}

export function prefereClaro(): boolean {
  return typeof window !== 'undefined' && typeof window.matchMedia === 'function' && window.matchMedia('(prefers-color-scheme: light)').matches
}

let aplicadas: string[] = []

/** Aplica tema + cor no documento (variáveis CSS, color-scheme e cor da barra do navegador). */
export function aplicarAparencia(aparencia: Aparencia, claro = prefereClaro()): void {
  limparAparencia()
  const modo = modoDoTema(aparencia.tema, claro)
  const { vars } = paletaDoSite(modo, aparencia.corDestaque)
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
export function lembrarAparencia(aparencia: Aparencia): void {
  try {
    localStorage.setItem(CHAVE, JSON.stringify(aparencia))
  } catch {
    // Armazenamento indisponível: o site só aplica o tema depois de carregar.
  }
}

export function aparenciaLembrada(): Aparencia | null {
  try {
    const salvo = JSON.parse(localStorage.getItem(CHAVE) ?? 'null') as Partial<Aparencia> | null
    return salvo && typeof salvo.tema === 'string' ? { tema: salvo.tema as TemaSite, corDestaque: salvo.corDestaque ?? null } : null
  } catch {
    return null
  }
}

/** Antes do primeiro desenho: aplica a aparência lembrada se a página aberta é do site. */
export function aplicarAparenciaLembrada(caminho: string): void {
  const lembrada = aparenciaLembrada()
  if (lembrada && ehRotaDoSite(caminho)) aplicarAparencia(lembrada)
}
