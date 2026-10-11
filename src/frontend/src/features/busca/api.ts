import { keepPreviousData, useQuery } from '@tanstack/react-query'
import { apiGet } from '@/lib/http'
import type { StatusAgendamento } from '@/types/domain'

export interface ClienteEncontrado {
  id: string
  nome: string
  telefone: string | null
  email: string | null
  bloqueado: boolean
}

export interface AgendamentoEncontrado {
  id: string
  /** yyyy-MM-dd */
  data: string
  inicioMin: number
  clienteNome: string | null
  servicoNome: string | null
  barbeiroNome: string | null
  status: StatusAgendamento
}

export interface ComandaEncontrada {
  id: string
  numero: string
  clienteId: string | null
  clienteNome: string | null
  barbeiroNome: string | null
  status: 'aberta' | 'fechada'
  fechadaEm: string | null
}

export interface ResultadoBusca {
  termo: string
  clientes: ClienteEncontrado[]
  agendamentos: AgendamentoEncontrado[]
  /** Vazia para quem não usa o caixa (o servidor já filtra por perfil). */
  comandas: ComandaEncontrada[]
}

/** Mínimo de letras para buscar no servidor. */
export const BUSCA_MINIMO = 2

/** Busca do topo do painel: clientes, agendamentos e comandas (poucos de cada). */
export function useBusca(termo: string, enabled = true) {
  const q = termo.trim()
  return useQuery({
    queryKey: ['busca', q],
    queryFn: () => apiGet<ResultadoBusca>(`/api/busca?q=${encodeURIComponent(q)}`),
    enabled: enabled && q.length >= BUSCA_MINIMO,
    staleTime: 30_000,
    // Enquanto a próxima busca chega, mantém os resultados anteriores na tela.
    placeholderData: keepPreviousData,
  })
}
