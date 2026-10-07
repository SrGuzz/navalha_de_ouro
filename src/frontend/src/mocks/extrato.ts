import { http, HttpResponse } from 'msw'
import type { Lancamento } from '@/features/extrato/api'

/** Extrato do cliente no dev sem backend (MSW). */
const dia = 86_400_000
const quando = (dias: number) => new Date(Date.now() - dias * dia).toISOString()

const base = (o: Partial<Lancamento> & Pick<Lancamento, 'id' | 'tipo' | 'titulo' | 'valor'>): Lancamento => ({
  detalhe: null,
  sentido: 'saida',
  status: 'pago',
  metodo: 'pix',
  data: quando(1),
  vencimento: null,
  partes: [],
  ...o,
})

const lancamentos: Lancamento[] = [
  base({ id: 'ass_out', tipo: 'assinatura', titulo: 'Assinatura Plano Ouro', valor: '89.90', status: 'pendente', metodo: 'cartao', data: quando(-3), vencimento: quando(-3).slice(0, 10), detalhe: 'Mensalidade com vencimento em breve' }),
  base({ id: 'com_1', tipo: 'presencial', titulo: 'Atendimento na barbearia', valor: '50.00', metodo: 'misto', data: quando(2), detalhe: 'Rafael · Corte (plano), 2× Pomada', partes: [{ metodo: 'pix', valor: '30.00' }, { metodo: 'dinheiro', valor: '20.00' }] }),
  base({ id: 'est_pag_2', tipo: 'estorno', titulo: 'Estorno · Barba', valor: '35.00', sentido: 'entrada', status: 'estornado', metodo: 'cartao', data: quando(6), detalhe: 'Valor devolvido pela forma de pagamento original.' }),
  base({ id: 'pag_2', tipo: 'servico', titulo: 'Barba', valor: '35.00', status: 'estornado', metodo: 'cartao', data: quando(8), detalhe: 'Rafael · atendimento cancelado' }),
  base({ id: 'pag_3', tipo: 'servico', titulo: 'Corte degradê', valor: '50.00', status: 'expirado', data: quando(12), detalhe: 'PIX gerado e não pago' }),
  base({ id: 'ass_set', tipo: 'assinatura', titulo: 'Assinatura Plano Ouro', valor: '89.90', metodo: 'cartao', data: quando(27), detalhe: 'Mensalidade' }),
  base({ id: 'pag_4', tipo: 'servico', titulo: 'Corte + barba', valor: '75.00', data: quando(33), detalhe: 'Lucas · atendimento' }),
  base({ id: 'ass_ago', tipo: 'assinatura', titulo: 'Assinatura Plano Ouro', valor: '89.90', metodo: 'cartao', data: quando(58), detalhe: 'Mensalidade' }),
]

function responder(request: Request) {
  const tipo = new URL(request.url).searchParams.get('tipo') ?? 'todos'
  const mapa: Record<string, Lancamento['tipo']> = { servicos: 'servico', assinatura: 'assinatura', presencial: 'presencial', estornos: 'estorno' }
  const filtrados = tipo === 'todos' ? lancamentos : lancamentos.filter((l) => l.tipo === mapa[tipo])
  return HttpResponse.json({
    resumo: {
      desde: quando(365).slice(0, 10),
      pago: '389.70',
      estornado: '35.00',
      liquido: '354.70',
      emAberto: { quantidade: 1, valor: '89.90' },
    },
    data: filtrados,
    meta: { currentPage: 1, lastPage: 1, perPage: 20, total: filtrados.length },
  })
}

export const extratoHandlers = [
  http.get('/api/cliente/extrato', ({ request }) => responder(request)),
  // Painel: mesmo extrato de exemplo para qualquer cliente.
  http.get('/api/clientes/:id/extrato', ({ request }) => responder(request)),
]
