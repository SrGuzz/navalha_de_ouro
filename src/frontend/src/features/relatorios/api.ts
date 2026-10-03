import { useQuery } from '@tanstack/react-query'
import { apiGet } from '@/lib/http'
import type { RelatorioTab } from './data'

/** Dados de um relatório vindos do backend (mesmo formato da tela). */
export type RelatorioData = Pick<RelatorioTab, 'chartTitle' | 'bars' | 'tableTitle' | 'headers' | 'rows'>

export interface RelatoriosResponse {
  periodo: { de: string; ate: string }
  faturamento?: RelatorioData
  produtos?: RelatorioData
  comissoes?: RelatorioData
  ocupacao?: RelatorioData
  noshow?: RelatorioData
  clientes?: RelatorioData
  assinaturas?: RelatorioData
  /** O plano inclui relatórios avançados? (ausente = backend antigo, sem restrição) */
  avancado?: boolean
  /** Relatórios que o plano atual não libera (vêm sem dados). */
  bloqueados?: string[]
}

export function useRelatorios(de: string, ate: string) {
  return useQuery({
    queryKey: ['relatorios', de, ate],
    queryFn: () => apiGet<RelatoriosResponse>(`/api/relatorios?de=${de}&ate=${ate}`),
    enabled: !!de && !!ate,
  })
}
