import { useQuery } from '@tanstack/react-query'
import { ApiError } from '@/lib/http'

/**
 * Diretório público de uma rede (GET /api/rede). O servidor resolve a rede SÓ
 * pelo Host desta página: o SPA não manda slug, query nem sessão.
 */
export type SituacaoDaUnidade = 'disponivel' | 'em_breve'

export interface UnidadeDoDiretorio {
  id: string
  nome: string
  endereco: string | null
  situacao: SituacaoDaUnidade
  /** Raiz do site da unidade, montada pelo servidor; null quando "Em breve". */
  url: string | null
}

export interface DiretorioDaRede {
  rede: { nome: string; slug: string }
  unidades: UnidadeDoDiretorio[]
}

const API_BASE = import.meta.env.VITE_API_URL ?? ''

const texto = (v: unknown): string | null => (typeof v === 'string' && v.trim() ? v.trim() : null)

/** Só endereços web absolutos viram link (nada de javascript:, data: ou caminho relativo). */
export function urlSegura(v: unknown): string | null {
  const bruto = texto(v)
  if (!bruto) return null
  try {
    const u = new URL(bruto)
    return u.protocol === 'https:' || u.protocol === 'http:' ? u.href : null
  } catch {
    return null
  }
}

function unidade(v: unknown): UnidadeDoDiretorio | null {
  if (!v || typeof v !== 'object') return null
  const u = v as Record<string, unknown>
  const id = typeof u.id === 'number' ? String(u.id) : texto(u.id)
  const nome = texto(u.nome)
  if (!id || !nome) return null
  const url = u.situacao === 'disponivel' ? urlSegura(u.url) : null
  // Disponível sem endereço válido não ganha link: aparece como "Em breve".
  const situacao: SituacaoDaUnidade = url ? 'disponivel' : 'em_breve'
  return { id, nome, endereco: texto(u.endereco), situacao, url }
}

/** Confere a resposta: só os campos do contrato chegam à tela. */
export function lerDiretorio(corpo: unknown): DiretorioDaRede {
  const c = (corpo ?? {}) as { rede?: { nome?: unknown; slug?: unknown }; unidades?: unknown }
  const nome = texto(c.rede?.nome)
  if (!nome || !Array.isArray(c.unidades)) throw new ApiError(502, 'Resposta inesperada do servidor.')
  return {
    rede: { nome, slug: texto(c.rede?.slug) ?? '' },
    unidades: c.unidades.map(unidade).filter((u): u is UnidadeDoDiretorio => u !== null),
  }
}

export async function buscarDiretorio(): Promise<DiretorioDaRede> {
  // Sem Authorization e sem cookies: a página é pública e não carrega sessão de ninguém.
  const res = await fetch(`${API_BASE}/api/rede`, { credentials: 'omit', headers: { Accept: 'application/json' } })
  if (!res.ok) throw new ApiError(res.status, `Erro ${res.status}`)
  return lerDiretorio(await res.json().catch(() => null))
}

/** 404 = rede inexistente ou desativada: não adianta tentar de novo. */
export function redeIndisponivel(erro: unknown): boolean {
  return erro instanceof ApiError && erro.status === 404
}

export function useDiretorioDaRede() {
  return useQuery({
    queryKey: ['site-da-rede', 'diretorio'],
    queryFn: buscarDiretorio,
    staleTime: 5 * 60_000,
    retry: (falhas, erro) => !redeIndisponivel(erro) && falhas < 1,
    refetchOnWindowFocus: false,
  })
}
