import { useQuery } from '@tanstack/react-query'
import { apiGet } from '@/lib/http'

export interface DashboardData {
  kpis: {
    faturamentoMes: number
    faturamentoMesAnterior: number
    mrr: number
    assinantesAtivos: number
    novosAssinantesMes: number
    agendamentosHoje: number
    concluidosHoje: number
    /** % de ocupação da agenda de hoje; null quando a barbearia não abre. */
    ocupacaoHoje: number | null
    /** % de faltas nos últimos 30 dias; null sem atendimentos no período. */
    taxaNoShow30d: number | null
    taxaNoShowAnterior: number | null
    ticketMedio: number | null
  }
  serie: { data: string; avulso: number; assinaturas: number }[]
  topServicos: { nome: string; qtd: number }[]
  alertas: { tipo: 'critico' | 'atencao' | 'info'; titulo: string; descricao: string; path: string }[]
}

/** Visão geral calculada no servidor, no fuso da barbearia. */
export function useDashboard() {
  return useQuery({ queryKey: ['dashboard'], queryFn: () => apiGet<DashboardData>('/api/dashboard') })
}
