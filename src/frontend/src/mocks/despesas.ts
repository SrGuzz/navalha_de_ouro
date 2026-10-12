import { delay, http, HttpResponse } from 'msw'
import { format, subMonths } from 'date-fns'
import type { Despesa, DespesaFixa, DespesasDoMes } from '@/features/despesas/api'

/**
 * Despesas no modo demonstração: começa com as contas do mês atual e do
 * anterior, e guarda o que for lançado enquanto a página estiver aberta.
 */

const hoje = () => format(new Date(), 'yyyy-MM-dd')
const mesDe = (dia: string) => dia.slice(0, 7)
const diaNoMes = (mes: string, dia: number) => {
  const [a, m] = mes.split('-').map(Number)
  return `${mes}-${String(Math.min(dia, new Date(a, m, 0).getDate())).padStart(2, '0')}`
}

let fixas: DespesaFixa[] = [
  { id: 'df1', descricao: 'Aluguel', categoria: 'aluguel', valor: 6500, dia: 10, forma: 'boleto', ativa: true },
  { id: 'df2', descricao: 'Internet', categoria: 'contas', valor: 150, dia: 15, forma: 'debito', ativa: true },
  { id: 'df3', descricao: 'Contador', categoria: 'impostos', valor: 450, dia: 20, forma: 'pix', ativa: true },
  { id: 'df4', descricao: 'Sistema da barbearia', categoria: 'sistemas', valor: 199, dia: 5, forma: 'cartao', ativa: true },
]

function semente(): Despesa[] {
  const atual = mesDe(hoje())
  const anterior = format(subMonths(new Date(), 1), 'yyyy-MM')
  const d = (id: string, mes: string, dia: number, descricao: string, categoria: Despesa['categoria'], valor: number, extra: Partial<Despesa> = {}): Despesa => {
    const data = diaNoMes(mes, dia)
    return { id, data, descricao, categoria, valor, forma: 'pix', paga: data <= hoje(), situacao: 'paga', observacao: null, fixaId: null, ...extra }
  }
  return [
    d('d1', atual, 5, 'Sistema da barbearia', 'sistemas', 199, { fixaId: 'df4', forma: 'cartao' }),
    d('d2', atual, 10, 'Aluguel', 'aluguel', 6500, { fixaId: 'df1', forma: 'boleto' }),
    d('d3', atual, 15, 'Internet', 'contas', 150, { fixaId: 'df2', forma: 'debito' }),
    d('d4', atual, 3, 'Conta de luz', 'contas', 820),
    d('d5', atual, 8, 'Pomadas e óleos (fornecedor)', 'produtos', 1450, { observacao: 'Nota 4521' }),
    d('d6', atual, 12, 'Toalhas e lâminas', 'insumos', 380, { forma: 'dinheiro' }),
    d('d7', atual, 25, 'Salário da recepção', 'pessoal', 2100, { forma: 'transferencia' }),
    d('d8', anterior, 10, 'Aluguel', 'aluguel', 6500, { fixaId: 'df1', forma: 'boleto', paga: true }),
    d('d9', anterior, 15, 'Internet', 'contas', 150, { fixaId: 'df2', forma: 'debito', paga: true }),
    d('d10', anterior, 25, 'Salário da recepção', 'pessoal', 2100, { forma: 'transferencia', paga: true }),
  ]
}

let despesas: Despesa[] = semente()

const situacao = (x: Despesa): Despesa['situacao'] => (x.paga ? 'paga' : x.data < hoje() ? 'atrasada' : 'a_pagar')
const r2 = (v: number) => Math.round(v * 100) / 100

function doMes(mes: string): DespesasDoMes {
  const lista = despesas
    .filter((x) => mesDe(x.data) === mes)
    .map((x) => ({ ...x, situacao: situacao(x) }))
    .sort((a, b) => a.data.localeCompare(b.data))
  const anterior = format(subMonths(new Date(`${mes}-15T12:00:00`), 1), 'yyyy-MM')
  const porCategoria = new Map<string, { valor: number; quantidade: number }>()
  for (const x of lista) {
    const c = porCategoria.get(x.categoria) ?? { valor: 0, quantidade: 0 }
    porCategoria.set(x.categoria, { valor: c.valor + x.valor, quantidade: c.quantidade + 1 })
  }
  const aPagar = lista.filter((x) => !x.paga)
  const atrasadas = lista.filter((x) => x.situacao === 'atrasada')
  return {
    mes,
    hoje: hoje(),
    despesas: lista,
    fixas: [...fixas]
      .sort((a, b) => Number(b.ativa) - Number(a.ativa) || a.dia - b.dia)
      .map((f) => ({ ...f, lancadaId: lista.find((x) => x.fixaId === f.id)?.id ?? null })),
    totais: {
      total: r2(lista.reduce((s, x) => s + x.valor, 0)),
      pagas: r2(lista.filter((x) => x.paga).reduce((s, x) => s + x.valor, 0)),
      aPagar: { quantidade: aPagar.length, valor: r2(aPagar.reduce((s, x) => s + x.valor, 0)) },
      atrasadas: { quantidade: atrasadas.length, valor: r2(atrasadas.reduce((s, x) => s + x.valor, 0)) },
      porCategoria: [...porCategoria.entries()]
        .map(([categoria, c]) => ({ categoria: categoria as Despesa['categoria'], valor: r2(c.valor), quantidade: c.quantidade }))
        .sort((a, b) => b.valor - a.valor),
    },
    anterior: { mes: anterior, total: r2(despesas.filter((x) => mesDe(x.data) === anterior).reduce((s, x) => s + x.valor, 0)) },
  }
}

function lancar(mes: string, ids?: string[]): number {
  let n = 0
  for (const f of fixas.filter((x) => x.ativa && (!ids || ids.includes(x.id)))) {
    if (despesas.some((x) => x.fixaId === f.id && mesDe(x.data) === mes)) continue
    const data = diaNoMes(mes, f.dia)
    despesas.push({ id: `d${Date.now()}${n}`, data, descricao: f.descricao, categoria: f.categoria, valor: f.valor, forma: f.forma, paga: data <= hoje(), situacao: 'paga', observacao: null, fixaId: f.id })
    n++
  }
  return n
}

export const despesasHandlers = [
  http.get('/api/despesas', async ({ request }) => {
    await delay(200)
    return HttpResponse.json(doMes(new URL(request.url).searchParams.get('mes') ?? mesDe(hoje())))
  }),
  http.post('/api/despesas', async ({ request }) => {
    await delay(200)
    const body = (await request.json()) as Omit<Despesa, 'id' | 'situacao' | 'fixaId'> & { repetirTodoMes?: boolean }
    let fixaId: string | null = null
    if (body.repetirTodoMes) {
      fixaId = `df${Date.now()}`
      fixas.push({ id: fixaId, descricao: body.descricao, categoria: body.categoria, valor: body.valor, dia: Number(body.data.slice(8, 10)), forma: body.forma, ativa: true })
    }
    const nova: Despesa = { ...body, id: `d${Date.now()}`, situacao: 'paga', fixaId, observacao: body.observacao ?? null }
    despesas.push(nova)
    return HttpResponse.json({ ...nova, situacao: situacao(nova) }, { status: 201 })
  }),
  http.patch('/api/despesas/:id', async ({ params, request }) => {
    await delay(150)
    const patch = (await request.json()) as Partial<Despesa>
    despesas = despesas.map((x) => (x.id === params.id ? { ...x, ...patch } : x))
    const d = despesas.find((x) => x.id === params.id)
    return d ? HttpResponse.json({ ...d, situacao: situacao(d) }) : new HttpResponse(null, { status: 404 })
  }),
  http.delete('/api/despesas/:id', async ({ params }) => {
    await delay(150)
    despesas = despesas.filter((x) => x.id !== params.id)
    return new HttpResponse(null, { status: 204 })
  }),
  http.post('/api/despesas/fixas/lancar', async ({ request }) => {
    await delay(200)
    const body = (await request.json()) as { mes: string; ids?: string[] }
    return HttpResponse.json({ mes: body.mes, lancadas: lancar(body.mes, body.ids) })
  }),
  http.post('/api/despesas/fixas', async ({ request }) => {
    await delay(200)
    const body = (await request.json()) as Omit<DespesaFixa, 'id' | 'ativa'> & { lancarNoMes?: string | null }
    const nova: DespesaFixa = { id: `df${Date.now()}`, descricao: body.descricao, categoria: body.categoria, valor: body.valor, dia: body.dia, forma: body.forma, ativa: true }
    fixas.push(nova)
    if (body.lancarNoMes) lancar(body.lancarNoMes, [nova.id])
    return HttpResponse.json(nova, { status: 201 })
  }),
  http.patch('/api/despesas/fixas/:id', async ({ params, request }) => {
    await delay(150)
    const patch = (await request.json()) as Partial<DespesaFixa>
    fixas = fixas.map((f) => (f.id === params.id ? { ...f, ...patch } : f))
    return HttpResponse.json(fixas.find((f) => f.id === params.id))
  }),
  http.delete('/api/despesas/fixas/:id', async ({ params }) => {
    await delay(150)
    fixas = fixas.filter((f) => f.id !== params.id)
    despesas = despesas.map((x) => (x.fixaId === params.id ? { ...x, fixaId: null } : x))
    return new HttpResponse(null, { status: 204 })
  }),
]
