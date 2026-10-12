import { keepPreviousData, useQuery } from '@tanstack/react-query'
import { apiGet } from '@/lib/http'

/** Quais grupos de Relatórios o plano libera. Os números vêm de cada aba. */
export interface RelatoriosResponse {
  periodo: { de: string; ate: string }
  /** O plano inclui relatórios avançados? */
  avancado: boolean
  /** Grupos que o plano atual não libera (clientes, assinaturas, produtos). */
  bloqueados: string[]
}

export function useRelatorios(de: string, ate: string) {
  return useQuery({
    queryKey: ['relatorios', de, ate],
    queryFn: () => apiGet<RelatoriosResponse>(`/api/relatorios?de=${de}&ate=${ate}`),
    enabled: !!de && !!ate,
  })
}

export type GrupoDoPainel = 'faturamento' | 'ocupacao' | 'comissoes' | 'assinaturas' | 'produtos'

/** Base de toda aba: o período pedido e até quando os números vão (hoje, se o período não acabou). */
export interface RespostaBase {
  periodo: { de: string; ate: string }
  referencia: string
}

/** Uma aba de Faturamento, Ocupação, Comissões, Assinaturas ou Produtos. */
export function useRelatorioPainel<T>(grupo: GrupoDoPainel, id: string, de: string, ate: string, opcoes: { profissional?: string | null } = {}) {
  const extra = opcoes.profissional ? `&profissional=${encodeURIComponent(opcoes.profissional)}` : ''
  return useQuery({
    queryKey: ['relatorios-painel', grupo, id, de, ate, opcoes.profissional ?? null],
    queryFn: () => apiGet<T>(`/api/relatorios/${grupo}/${id}?de=${de}&ate=${ate}${extra}`),
    enabled: !!de && !!ate,
    staleTime: 60_000,
    // Trocar o mês ou o profissional mantém a tela anterior até os números novos chegarem.
    placeholderData: keepPreviousData,
  })
}
