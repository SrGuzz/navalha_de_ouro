import { useInfiniteQuery } from '@tanstack/react-query'
import { apiGet } from '@/lib/http'
import type { DadosEstorno } from '@/types/domain'

export type TipoLancamento = 'servico' | 'assinatura' | 'presencial' | 'estorno'
export type StatusLancamento = 'pago' | 'pendente' | 'vencido' | 'expirado' | 'recusado' | 'cancelado' | 'estornado'
export type MetodoLancamento = 'pix' | 'cartao' | 'boleto' | 'dinheiro' | 'credito' | 'misto' | null
export type FiltroExtrato = 'todos' | 'servicos' | 'assinatura' | 'presencial' | 'estornos'

export interface Lancamento extends DadosEstorno {
  id: string
  tipo: TipoLancamento
  titulo: string
  detalhe: string | null
  valor: string
  /** saída = cobrança; entrada = estorno devolvido. */
  sentido: 'saida' | 'entrada'
  status: StatusLancamento
  metodo: MetodoLancamento
  data: string | null
  vencimento: string | null
  /** Pagamento dividido no balcão (ex.: PIX + dinheiro). */
  partes: { metodo: MetodoLancamento; valor: string }[]
}

export interface ResumoExtrato {
  desde: string
  pago: string
  estornado: string
  liquido: string
  emAberto: { quantidade: number; valor: string }
}

export interface PaginaExtrato {
  resumo: ResumoExtrato
  data: Lancamento[]
  meta: { currentPage: number; lastPage: number; perPage: number; total: number }
}

/**
 * Sem `clienteId`: o próprio extrato (área do cliente). Com `clienteId`: o de um
 * cliente pelo painel (dono/gerente/recepção).
 */
export function useExtrato(filtro: FiltroExtrato, clienteId?: string) {
  const base = clienteId ? `/api/clientes/${encodeURIComponent(clienteId)}/extrato` : '/api/cliente/extrato'
  return useInfiniteQuery({
    queryKey: ['extrato-cliente', clienteId ?? 'eu', filtro],
    queryFn: ({ pageParam }) => apiGet<PaginaExtrato>(`${base}?tipo=${filtro}&page=${pageParam}`),
    initialPageParam: 1,
    getNextPageParam: (ultima) => (ultima.meta.currentPage < ultima.meta.lastPage ? ultima.meta.currentPage + 1 : undefined),
  })
}
