import { useQuery } from '@tanstack/react-query'
import { apiGet } from '@/lib/http'

export interface ComissaoBarbeiro {
  barbeiroId: string
  nome: string
  atendimentos: number
  /** Valor dos serviços cobrados avulso e pela assinatura. */
  avulso: number
  assinatura: number
  /** % efetivo (comissão ÷ valor dos serviços). */
  percentual: number
  total: number
}

export interface ComissoesResposta {
  periodo: { de: string; ate: string }
  barbeiros: ComissaoBarbeiro[]
}

/** Comissões do mês corrente (até hoje). O barbeiro recebe só a própria. */
export function useComissoes() {
  return useQuery({ queryKey: ['comissoes'], queryFn: () => apiGet<ComissoesResposta>('/api/comissoes') })
}
