import { keepPreviousData, useQuery, useQueryClient } from '@tanstack/react-query'
import { ApiError, apiGet, assinaturaInativa } from '@/lib/http'

export interface UnidadeDaRede {
  id: string
  nome: string
  /** A barbearia deste endereço. */
  atual: boolean
  matriz: boolean
  /** Endereço do painel da unidade, montado pelo servidor (nunca pelo navegador). */
  url: string
  acesso?: { podeTrocar: boolean; perfilDestino: 'dono' | 'gerente' | null; motivo: string | null; iniciarUrl: string | null }
}

export interface UnidadesDaRede {
  rede: { id: string; nome: string } | null
  unidades: UnidadeDaRede[]
}

/**
 * A lista informa vínculos explícitos; autorização efetiva é revalidada na troca.
 * Barbearia independente → `{ rede: null, unidades: [] }`.
 */
export function useUnidadesDaRede(enabled = true) {
  return useQuery({
    queryKey: ['rede', 'unidades'],
    queryFn: () => apiGet<UnidadesDaRede>('/api/rede/unidades'),
    // Só com sessão do painel ativa (mesmo motivo das notificações).
    enabled,
    staleTime: 5 * 60_000,
  })
}

/** Números de uma unidade (ou o total da rede) no período, já calculados pelo servidor. */
export interface NumerosDoConsolidado {
  faturamento: number
  vendas: number
  ticketMedio: number | null
  minutosDisponiveis: number
  minutosVendidos: number
  /** 0–100; null sem minutos disponíveis. */
  ocupacao: number | null
  comissoes: number
  mrr: number
  assinaturasAtivas: number
}

export interface UnidadeDoConsolidado extends NumerosDoConsolidado {
  id: string
  nome: string
  matriz: boolean
  timezone: string
}

export interface Consolidado {
  periodo: { de: string; ate: string }
  rede: { id: string; nome: string }
  /** Todas as unidades no mesmo fuso? Sem isso não há total (os dias não batem). */
  fusoUnico: boolean
  fuso: string | null
  unidades: UnidadeDoConsolidado[]
  /** Recalculado pelos brutos; null quando os fusos divergem. */
  total: NumerosDoConsolidado | null
}

export const CHAVE_ACESSO_CONSOLIDADO = ['rede', 'acesso-consolidado'] as const
export const CHAVE_CONSOLIDADO = ['rede', 'consolidado'] as const

/** O dono da matriz pode ver o consolidado da rede? (liberado pela AW Code) */
export function useAcessoConsolidado(enabled = true) {
  return useQuery({
    queryKey: CHAVE_ACESSO_CONSOLIDADO,
    queryFn: () => apiGet<{ pode: boolean }>('/api/rede/consolidado/acesso'),
    enabled,
    staleTime: 5 * 60_000,
  })
}

/** Erros que não melhoram tentando de novo: sem acesso ou período recusado. */
const definitivo = (e: unknown) => e instanceof ApiError && (e.status === 403 || e.status === 422)

/**
 * Relatório consolidado da rede no período. Um 403 (acesso retirado) marca
 * `pode: false` na hora: o menu some e a página para de mostrar os números.
 * (O 403 da mensalidade pendente tem tratamento próprio do painel.)
 */
export function useConsolidado(de: string, ate: string, enabled = true) {
  const qc = useQueryClient()
  return useQuery({
    queryKey: [...CHAVE_CONSOLIDADO, de, ate],
    queryFn: async () => {
      try {
        return await apiGet<Consolidado>(`/api/rede/consolidado?de=${de}&ate=${ate}`)
      } catch (e) {
        if (e instanceof ApiError && e.status === 403 && !assinaturaInativa(e)) qc.setQueryData(CHAVE_ACESSO_CONSOLIDADO, { pode: false })
        throw e
      }
    },
    enabled: enabled && !!de && !!ate,
    staleTime: 60_000,
    retry: (n, e) => !definitivo(e) && n < 1,
    placeholderData: keepPreviousData,
  })
}
