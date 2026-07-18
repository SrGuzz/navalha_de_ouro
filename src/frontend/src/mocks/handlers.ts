import { http, HttpResponse } from 'msw'
import { barbeiros } from './data/barbeiros'
import { servicos as servicosSeed } from './data/servicos'
import { clientes as clientesSeed } from './data/clientes'
import { agendamentos as agendamentosSeed } from './data/agendamentos'
import { planos as planosSeed } from './data/planos'
import { produtos as produtosSeed } from './data/produtos'
import { assinantes as assinantesSeed } from './data/assinantes'
import { comandas as comandasSeed } from './data/comandas'
import type { Agendamento, Cliente, Comanda, PlanoAssinatura, Produto, Servico } from '@/types/domain'

// mutable in-memory copies so writes persist for the session
const clientes = [...clientesSeed]
const agendamentos = [...agendamentosSeed]
const servicos = servicosSeed.map((s) => ({ ...s }))
const planos = planosSeed.map((p) => ({ ...p }))
const produtos = produtosSeed.map((p) => ({ ...p }))
const assinantes = assinantesSeed.map((a) => ({ ...a }))
const comandas = comandasSeed.map((c) => ({ ...c, itens: [...c.itens] }))

function delay(min = 150, max = 380) {
  const ms = Math.floor(Math.random() * (max - min)) + min
  return new Promise((resolve) => setTimeout(resolve, ms))
}

export const handlers = [
  http.get('/api/barbeiros', async () => {
    await delay()
    return HttpResponse.json(barbeiros)
  }),

  http.get('/api/servicos', async () => {
    await delay()
    return HttpResponse.json(servicos)
  }),

  http.post('/api/servicos', async ({ request }) => {
    await delay()
    const body = (await request.json()) as Partial<Servico>
    const novo: Servico = {
      id: `s${servicos.length + 1}`,
      nome: body.nome ?? '',
      duracaoMin: body.duracaoMin ?? 30,
      preco: body.preco ?? 0,
      comissaoPct: body.comissaoPct ?? 40,
      tipo: body.tipo ?? 'servico',
      ativo: body.ativo ?? true,
      cobrePorAssinatura: body.cobrePorAssinatura ?? false,
    }
    servicos.push(novo)
    return HttpResponse.json(novo, { status: 201 })
  }),

  http.patch('/api/servicos/:id', async ({ params, request }) => {
    await delay()
    const idx = servicos.findIndex((s) => s.id === params.id)
    if (idx === -1) return new HttpResponse(null, { status: 404 })
    const patch = (await request.json()) as Partial<Servico>
    servicos[idx] = { ...servicos[idx], ...patch }
    return HttpResponse.json(servicos[idx])
  }),

  http.get('/api/clientes', async () => {
    await delay()
    return HttpResponse.json(clientes)
  }),

  http.get('/api/clientes/:id', async ({ params }) => {
    await delay()
    const cliente = clientes.find((c) => c.id === params.id)
    if (!cliente) return new HttpResponse(null, { status: 404 })
    return HttpResponse.json(cliente)
  }),

  http.patch('/api/clientes/:id', async ({ params, request }) => {
    await delay()
    const idx = clientes.findIndex((c) => c.id === params.id)
    if (idx === -1) return new HttpResponse(null, { status: 404 })
    const patch = (await request.json()) as Partial<Cliente>
    clientes[idx] = { ...clientes[idx], ...patch }
    return HttpResponse.json(clientes[idx])
  }),

  http.post('/api/clientes', async ({ request }) => {
    await delay()
    const body = (await request.json()) as Partial<Cliente>
    const novo: Cliente = {
      id: `c${clientes.length + 1}`,
      nome: body.nome ?? '',
      telefone: body.telefone ?? '',
      email: body.email,
      clienteDesde: new Date().toISOString().slice(0, 10),
      visitas: 0,
      faltas: 0,
      fidelidadeSelos: 0,
      creditos: 0,
    }
    clientes.push(novo)
    return HttpResponse.json(novo, { status: 201 })
  }),

  http.get('/api/agendamentos', async ({ request }) => {
    await delay()
    const url = new URL(request.url)
    const data = url.searchParams.get('data')
    const clienteId = url.searchParams.get('clienteId')
    let result = agendamentos
    if (data) result = result.filter((a) => a.data === data)
    if (clienteId) result = result.filter((a) => a.clienteId === clienteId)
    return HttpResponse.json(result)
  }),

  http.post('/api/agendamentos', async ({ request }) => {
    await delay()
    const body = (await request.json()) as Partial<Agendamento>
    const novo: Agendamento = {
      id: `ag${agendamentos.length + 1}`,
      clienteId: body.clienteId ?? '',
      clienteNome: body.clienteNome ?? '',
      servicoId: body.servicoId ?? '',
      servicoNome: body.servicoNome ?? '',
      barbeiroId: body.barbeiroId ?? '',
      data: body.data ?? new Date().toISOString().slice(0, 10),
      inicioMin: body.inicioMin ?? 540,
      duracaoMin: body.duracaoMin ?? 45,
      status: body.status ?? 'agendado',
      pago: body.pago ?? false,
      assinante: body.assinante ?? false,
      observacoes: body.observacoes,
      formaPagamento: body.formaPagamento,
    }
    agendamentos.push(novo)
    return HttpResponse.json(novo, { status: 201 })
  }),

  http.patch('/api/agendamentos/:id', async ({ params, request }) => {
    await delay()
    const idx = agendamentos.findIndex((a) => a.id === params.id)
    if (idx === -1) return new HttpResponse(null, { status: 404 })
    const patch = (await request.json()) as Partial<Agendamento>
    agendamentos[idx] = { ...agendamentos[idx], ...patch }
    return HttpResponse.json(agendamentos[idx])
  }),

  http.delete('/api/agendamentos/:id', async ({ params }) => {
    await delay()
    const idx = agendamentos.findIndex((a) => a.id === params.id)
    if (idx === -1) return new HttpResponse(null, { status: 404 })
    agendamentos.splice(idx, 1)
    return new HttpResponse(null, { status: 204 })
  }),

  http.get('/api/planos', async () => {
    await delay()
    return HttpResponse.json(planos)
  }),

  http.post('/api/planos', async ({ request }) => {
    await delay()
    const body = (await request.json()) as Partial<PlanoAssinatura>
    const novo: PlanoAssinatura = {
      id: `p${planos.length + 1}`,
      nome: body.nome ?? '',
      precoMensal: body.precoMensal ?? 0,
      ciclo: body.ciclo ?? 'mensal',
      servicosIncluidos: body.servicosIncluidos ?? [],
      beneficiosExtras: body.beneficiosExtras,
      assinantesAtivos: 0,
    }
    planos.push(novo)
    return HttpResponse.json(novo, { status: 201 })
  }),

  http.patch('/api/planos/:id', async ({ params, request }) => {
    await delay()
    const idx = planos.findIndex((p) => p.id === params.id)
    if (idx === -1) return new HttpResponse(null, { status: 404 })
    const patch = (await request.json()) as Partial<PlanoAssinatura>
    planos[idx] = { ...planos[idx], ...patch }
    return HttpResponse.json(planos[idx])
  }),

  http.get('/api/assinantes', async () => {
    await delay()
    return HttpResponse.json(assinantes)
  }),

  http.patch('/api/assinantes/:id', async ({ params, request }) => {
    await delay()
    const idx = assinantes.findIndex((a) => a.id === params.id)
    if (idx === -1) return new HttpResponse(null, { status: 404 })
    const patch = (await request.json()) as Partial<(typeof assinantes)[number]>
    assinantes[idx] = { ...assinantes[idx], ...patch }
    return HttpResponse.json(assinantes[idx])
  }),

  http.get('/api/produtos', async () => {
    await delay()
    return HttpResponse.json(produtos)
  }),

  http.patch('/api/produtos/:id', async ({ params, request }) => {
    await delay()
    const idx = produtos.findIndex((p) => p.id === params.id)
    if (idx === -1) return new HttpResponse(null, { status: 404 })
    const patch = (await request.json()) as Partial<Produto>
    produtos[idx] = { ...produtos[idx], ...patch }
    return HttpResponse.json(produtos[idx])
  }),

  http.get('/api/comandas', async () => {
    await delay()
    return HttpResponse.json(comandas)
  }),

  http.patch('/api/comandas/:id', async ({ params, request }) => {
    await delay()
    const idx = comandas.findIndex((c) => c.id === params.id)
    if (idx === -1) return new HttpResponse(null, { status: 404 })
    const patch = (await request.json()) as Partial<Comanda>
    comandas[idx] = { ...comandas[idx], ...patch }
    return HttpResponse.json(comandas[idx])
  }),
]
