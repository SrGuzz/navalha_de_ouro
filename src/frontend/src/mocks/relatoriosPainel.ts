import { delay, http, HttpResponse } from 'msw'
import type { GrupoDoPainel } from '@/features/relatorios/api'
import type { RelatoriosDeAssinaturas } from '@/features/relatorios/assinaturas/tipos'
import type { RelatoriosDeComissoes } from '@/features/relatorios/comissoes/tipos'
import type { DiaDeFaturamento, RelatoriosDeFaturamento } from '@/features/relatorios/faturamento/tipos'
import type { RelatoriosDeOcupacao } from '@/features/relatorios/ocupacao/tipos'
import type { RelatoriosDeProdutos } from '@/features/relatorios/produtos/tipos'

/**
 * Exemplo dos relatórios de Faturamento, Ocupação, Comissões, Assinaturas e
 * Produtos (outubro/2026) para o modo demonstração e os testes. Os números
 * conversam entre si: 4 profissionais, R$ 48.680 no mês, 74 assinantes.
 */

const base = { periodo: { de: '2026-10-01', ate: '2026-10-31' }, referencia: '2026-10-31' }
const PROF = [
  { id: 'b1', nome: 'Rafael Torres' },
  { id: 'b2', nome: 'Diego Nunes' },
  { id: 'b3', nome: 'Caio Martins' },
  { id: 'b4', nome: 'André Luz' },
]
const r2 = (v: number) => Math.round(v * 100) / 100

/** Receita por dia: base de cada dia da semana (ter a sáb) e desvios que somam zero. */
function diasDoMes(ano: number, mes: number, fator: number): DiaDeFaturamento[] {
  const baseDia: Record<number, number> = { 2: 1530, 3: 1710, 4: 1486, 5: 2052, 6: 3606 }
  const desvio: Record<number, number[]> = { 4: [-120, 60, -30, 90], 5: [-150, 80, -40, 130, -20] }
  const total = new Date(ano, mes + 1, 0).getDate()
  const porSemana: Record<number, number> = {}
  for (let d = 1; d <= total; d++) porSemana[new Date(ano, mes, d).getDay()] = (porSemana[new Date(ano, mes, d).getDay()] ?? 0) + 1
  const vistos: Record<number, number> = {}
  return Array.from({ length: total }, (_, i) => {
    const d = i + 1
    const w = new Date(ano, mes, d).getDay()
    const dia = `${ano}-${String(mes + 1).padStart(2, '0')}-${String(d).padStart(2, '0')}`
    if (!baseDia[w]) return { dia, semana: w, aberto: false, valor: 0 }
    vistos[w] = (vistos[w] ?? -1) + 1
    return { dia, semana: w, aberto: true, valor: Math.round((baseDia[w] + desvio[porSemana[w]][vistos[w]]) * fator) }
  })
}

export function relatoriosPainelDeExemplo(): {
  faturamento: RelatoriosDeFaturamento
  ocupacao: RelatoriosDeOcupacao
  comissoes: RelatoriosDeComissoes
  assinaturas: RelatoriosDeAssinaturas
  produtos: RelatoriosDeProdutos
} {
  const outubro = diasDoMes(2026, 9, 1)
  const setembroBruto = diasDoMes(2026, 8, 1)
  const fatorSet = 45300 / setembroBruto.reduce((s, d) => s + (d.valor ?? 0), 0)
  const setembro = diasDoMes(2026, 8, fatorSet)
  const abertos = outubro.filter((d) => d.aberto)
  const ordenados = [...abertos].sort((a, b) => (b.valor ?? 0) - (a.valor ?? 0))
  const porSemana = [2, 3, 4, 5, 6].map((s) => {
    const dias = abertos.filter((d) => d.semana === s)
    return { semana: s, valor: dias.reduce((t, d) => t + (d.valor ?? 0), 0), dias: dias.length }
  })
  const composicao = (servicosBalcao: number, servicosSite: number, produtos: number, mensalidades: number, estornos: number) => ({
    receita: r2(servicosBalcao + servicosSite + produtos + mensalidades - estornos),
    servicosBalcao,
    servicosSite,
    produtos,
    mensalidades,
    estornos,
  })

  const faturamento: RelatoriosDeFaturamento = {
    resumo: {
      ...base,
      kpis: { ...composicao(31270, 5210, 3210, 9230, 240), ticketMedio: 62.9, vendas: 631 },
      anterior: composicao(29290, 4310, 2800, 8900, 0),
      meses: [
        { mes: '2026-05', ...composicao(28700, 2500, 2600, 6900, 0) },
        { mes: '2026-06', ...composicao(29900, 2900, 2900, 7400, 120) },
        { mes: '2026-07', ...composicao(30400, 3500, 2700, 7900, 0) },
        { mes: '2026-08', ...composicao(30200, 3900, 3100, 8400, 90) },
        { mes: '2026-09', ...composicao(29290, 4310, 2800, 8900, 0) },
        { mes: '2026-10', ...composicao(31270, 5210, 3210, 9230, 240) },
      ],
    },
    lucro: {
      ...base,
      kpis: { receita: 48680, comissoes: 16807, despesas: 21300, lucro: 10573, margem: 21.7, lucroAnterior: 8000, receitaAnterior: 45300 },
      receita: composicao(31270, 5210, 3210, 9230, 240),
      despesas: [
        { categoria: 'aluguel', valor: 6500, quantidade: 1 },
        { categoria: 'pessoal', valor: 6200, quantidade: 2 },
        { categoria: 'produtos', valor: 2900, quantidade: 3 },
        { categoria: 'contas', valor: 1480, quantidade: 3 },
        { categoria: 'impostos', valor: 1350, quantidade: 2 },
        { categoria: 'insumos', valor: 1120, quantidade: 4 },
        { categoria: 'taxas', valor: 700, quantidade: 1 },
        { categoria: 'marketing', valor: 600, quantidade: 1 },
        { categoria: 'sistemas', valor: 450, quantidade: 2 },
      ],
      depois: { quantidade: 0, valor: 0 },
      fixasPendentes: { mes: '2026-10', quantidade: 1, valor: 450 },
      semDespesas: false,
      meses: [
        ['2026-05', 40700, 14200, 20100],
        ['2026-06', 42980, 14900, 20400],
        ['2026-07', 44500, 15400, 20900],
        ['2026-08', 45510, 15900, 21000],
        ['2026-09', 45300, 16200, 21100],
        ['2026-10', 48680, 16807, 21300],
      ].map(([mes, receita, comissoes, despesas]) => {
        const lucro = Number(receita) - Number(comissoes) - Number(despesas)
        return { mes: String(mes), receita: Number(receita), comissoes: Number(comissoes), despesas: Number(despesas), lucro, margem: Math.round((lucro / Number(receita)) * 1000) / 10 }
      }),
    },
    diario: {
      ...base,
      kpis: { total: 48680, mediaDiaAberto: r2(48680 / abertos.length), diasAbertos: abertos.length, melhor: ordenados[0], pior: ordenados[ordenados.length - 1], projecao: null },
      dias: outubro,
      anterior: setembro.map((d) => ({ dia: d.dia, valor: d.valor ?? 0 })),
      porSemana,
    },
    itens: {
      ...base,
      servicos: [
        { nome: 'Corte Degradê', quantidade: 241, receita: 13255 },
        { nome: 'Corte Clássico', quantidade: 198, receita: 8910 },
        { nome: 'Barba Completa', quantidade: 236, receita: 8260 },
        { nome: 'Corte Infantil', quantidade: 54, receita: 1890 },
        { nome: 'Pigmentação', quantidade: 31, receita: 1860 },
        { nome: 'Sobrancelha', quantidade: 87, receita: 1305 },
        { nome: 'Hidratação', quantidade: 25, receita: 1000 },
      ],
      produtos: [
        { nome: 'Pomada Matte', quantidade: 34, receita: 1530 },
        { nome: 'Óleo para barba', quantidade: 18, receita: 702 },
        { nome: 'Shampoo para barba', quantidade: 15, receita: 450 },
        { nome: 'Balm hidratante', quantidade: 12, receita: 348 },
        { nome: 'Cera modeladora', quantidade: 6, receita: 180 },
      ],
      cobertos: { quantidade: 112, valor: 5380 },
      comAdicional: 38.4,
      combinacoes: [
        { nome: 'Corte Degradê + Barba Completa', vezes: 96 },
        { nome: 'Corte Clássico + Barba Completa', vezes: 71 },
        { nome: 'Corte Degradê + Sobrancelha', vezes: 38 },
        { nome: 'Corte Clássico + Hidratação', vezes: 12 },
      ],
    },
    formas: {
      ...base,
      formas: [
        { origem: 'balcao', forma: 'pix', valor: 14380, quantidade: 231 },
        { origem: 'balcao', forma: 'cartao', valor: 12940, quantidade: 198 },
        { origem: 'mensalidade', forma: 'cartao', valor: 9230, quantidade: 71 },
        { origem: 'balcao', forma: 'dinheiro', valor: 5960, quantidade: 102 },
        { origem: 'site', forma: 'pix', valor: 3890, quantidade: 64 },
        { origem: 'site', forma: 'cartao', valor: 1320, quantidade: 21 },
        { origem: 'balcao', forma: 'credito', valor: 1200, quantidade: 19 },
      ],
      total: 48920,
      estornos: { valor: 240, quantidade: 3 },
    },
    caixa: {
      ...base,
      kpis: { fechamentos: 23, comDiferenca: 3, somaDiferencas: -37, sangrias: { valor: 1250, quantidade: 5 }, suprimentos: { valor: 300, quantidade: 2 }, abertos: 0 },
      fechamentos: [
        ['2026-10-31T19:12:00-03:00', 412, 412],
        ['2026-10-30T19:40:00-03:00', 386.5, 366.5],
        ['2026-10-29T19:05:00-03:00', 298, 298],
        ['2026-10-24T18:20:00-03:00', 655, 640],
        ['2026-10-17T18:31:00-03:00', 702, 700],
        ['2026-10-16T19:02:00-03:00', 344, 344],
      ].map(([quando, esperado, contado], i) => ({
        id: `cx${i}`,
        abertoEm: String(quando).replace(/T\d\d:\d\d/, 'T08:55'),
        fechadoEm: String(quando),
        abertoPor: i % 2 ? 'Marina Alves' : 'Lucas Prado',
        fechadoPor: i % 2 ? 'Marina Alves' : 'Lucas Prado',
        inicial: 150,
        dinheiro: r2(Number(esperado) - 150),
        esperado: Number(esperado),
        contado: Number(contado),
        diferenca: r2(Number(contado) - Number(esperado)),
        observacao: null,
      })),
      movimentos: [
        { id: 'm1', dia: '2026-10-28', tipo: 'sangria', motivo: 'Depósito no banco', por: 'Lucas Prado', valor: 500 },
        { id: 'm2', dia: '2026-10-21', tipo: 'sangria', motivo: 'Compra de toalhas', por: 'Marina Alves', valor: 180 },
        { id: 'm3', dia: '2026-10-20', tipo: 'suprimento', motivo: 'Troco', por: 'Marina Alves', valor: 150 },
      ],
    },
    receber: {
      ...base,
      referencia: '2026-10-11',
      emAndamento: true,
      desde: '2026-10-11',
      kpis: {
        recebido: 17320,
        horarios: { quantidade: 296, valor: 18640 },
        mensalidades: { quantidade: 24, valor: 3120 },
        pixAguardando: { quantidade: 3, valor: 165 },
        taxaFaltas: 4.1,
        previsto: r2(18640 * 0.959 + 3120),
        fechamento: r2(17320 + 18640 * 0.959 + 3120),
      },
      semanas: [
        { de: '2026-10-13', ate: '2026-10-18', horarios: 104, valor: 6157 },
        { de: '2026-10-19', ate: '2026-10-25', horarios: 96, valor: 5735 },
        { de: '2026-10-26', ate: '2026-10-31', horarios: 96, valor: 5984 },
      ],
    },
  }

  const horasDia = [9, 10, 11, 12, 13, 14, 15, 16, 17, 18]
  const ocupacaoPorDia: Record<number, number[]> = {
    2: [34, 41, 52, 44, 36, 47, 58, 72, 78, 64],
    3: [40, 48, 57, 50, 43, 54, 64, 76, 82, 68],
    4: [44, 52, 61, 53, 46, 58, 69, 80, 86, 72],
    5: [52, 61, 70, 58, 55, 68, 79, 90, 94, 81],
    6: [84, 93, 97, 91, 88, 95, 98, 96, 90, 72],
  }
  const fatorProf = [1.12, 1.02, 0.93, 0.8]
  const ocupacao: RelatoriosDeOcupacao = {
    taxa: {
      ...base,
      kpis: { pct: 68, pctAnterior: 65, disponivel: 47400, vendido: 32220, receitaPorHora: 67.93 },
      porProfissional: [
        { ...PROF[0], disponivel: 11880, vendido: 9600, pct: 80.8 },
        { ...PROF[1], disponivel: 11340, vendido: 8400, pct: 74.1 },
        { ...PROF[2], disponivel: 12420, vendido: 7800, pct: 62.8 },
        { ...PROF[3], disponivel: 11760, vendido: 6420, pct: 54.6 },
      ],
      semanas: [
        { de: '2026-10-01', ate: '2026-10-04', disponivel: 6800, vendido: 4350, pct: 64 },
        { de: '2026-10-05', ate: '2026-10-11', disponivel: 10150, vendido: 7310, pct: 72 },
        { de: '2026-10-12', ate: '2026-10-18', disponivel: 10150, vendido: 7000, pct: 69 },
        { de: '2026-10-19', ate: '2026-10-25', disponivel: 10150, vendido: 7210, pct: 71 },
        { de: '2026-10-26', ate: '2026-10-31', disponivel: 10150, vendido: 6350, pct: 62.6 },
      ],
    },
    mapa: {
      ...base,
      profissionais: PROF,
      celulas: PROF.flatMap((p, k) =>
        Object.entries(ocupacaoPorDia).flatMap(([semana, pcts]) =>
          horasDia.map((hora, i) => ({ barbeiroId: p.id, semana: Number(semana), hora, disponivel: 300, vendido: Math.min(300, Math.round(3 * pcts[i] * fatorProf[k])) })),
        ),
      ),
      esperaPorSemana: { '5': 6, '6': 14 },
    },
    proximos: {
      ...base,
      referencia: '2026-10-13',
      duracao: 30,
      valorMedio: 56.2,
      profissionais: PROF,
      dias: [
        { dia: '2026-10-13', livres: 31, porProfissional: [{ id: 'b1', livres: 4 }, { id: 'b2', livres: 7 }, { id: 'b3', livres: 9 }, { id: 'b4', livres: 11 }], espera: 1 },
        { dia: '2026-10-14', livres: 27, porProfissional: [{ id: 'b1', livres: 3 }, { id: 'b2', livres: 6 }, { id: 'b3', livres: 8 }, { id: 'b4', livres: 10 }], espera: 0 },
        { dia: '2026-10-15', livres: 22, porProfissional: [{ id: 'b1', livres: 2 }, { id: 'b2', livres: 5 }, { id: 'b3', livres: 6 }, { id: 'b4', livres: 9 }], espera: 2 },
        { dia: '2026-10-16', livres: 12, porProfissional: [{ id: 'b1', livres: 0 }, { id: 'b2', livres: 2 }, { id: 'b3', livres: 4 }, { id: 'b4', livres: 6 }], espera: 3 },
        { dia: '2026-10-17', livres: 3, porProfissional: [{ id: 'b1', livres: 0 }, { id: 'b2', livres: 0 }, { id: 'b3', livres: 1 }, { id: 'b4', livres: 2 }], espera: 4 },
      ],
      hoje: [
        { inicioMin: 600, barbeiroId: 'b3', nome: 'Caio Martins' },
        { inicioMin: 630, barbeiroId: 'b4', nome: 'André Luz' },
        { inicioMin: 660, barbeiroId: 'b4', nome: 'André Luz' },
        { inicioMin: 840, barbeiroId: 'b2', nome: 'Diego Nunes' },
        { inicioMin: 930, barbeiroId: 'b3', nome: 'Caio Martins' },
        { inicioMin: 960, barbeiroId: 'b4', nome: 'André Luz' },
        { inicioMin: 1050, barbeiroId: 'b2', nome: 'Diego Nunes' },
      ],
      hojeTotal: 31,
    },
    antecedencia: {
      ...base,
      total: 689,
      medianaDias: 2.6,
      faixas: { mesmo_dia: 152, '1': 124, '2_3': 165, '4_7': 158, '8_mais': 90 },
      enchimento: [
        { semana: 2, antes7: 12, antes3: 24, vespera: 41, final: 58 },
        { semana: 3, antes7: 15, antes3: 29, vespera: 47, final: 64 },
        { semana: 4, antes7: 18, antes3: 33, vespera: 52, final: 68 },
        { semana: 5, antes7: 31, antes3: 50, vespera: 66, final: 79 },
        { semana: 6, antes7: 52, antes3: 71, vespera: 85, final: 94 },
      ],
    },
    perdas: {
      ...base,
      kpis: { minutos: 2460, pctDaEscala: 5, valorEstimado: 2785, valorFaltas: 935, faltas: 17, faltasMin: 780, tardios: 11, tardiosMin: 480, folgaMin: 1080, bloqueioMin: 120, prazoHoras: 12 },
      porProfissional: [
        { ...PROF[0], faltas: 3, faltasMin: 132, tardios: 2, tardiosMin: 90, folgaDias: 0, folgaMin: 0, bloqueioMin: 0 },
        { ...PROF[1], faltas: 5, faltasMin: 228, tardios: 3, tardiosMin: 138, folgaDias: 1, folgaMin: 540, bloqueioMin: 0 },
        { ...PROF[2], faltas: 4, faltasMin: 180, tardios: 3, tardiosMin: 132, folgaDias: 0, folgaMin: 0, bloqueioMin: 120 },
        { ...PROF[3], faltas: 5, faltasMin: 240, tardios: 3, tardiosMin: 120, folgaDias: 1, folgaMin: 540, bloqueioMin: 0 },
      ],
    },
  }

  const producao = [
    { atendimentos: 214, producao: 13480, comissao: 5411, hist: [11900, 12300, 12700, 12600, 12720, 13480], ocup: 80.8, ret: 68, novos: 41, nota: 4.9, aval: 38, faltas: 3, un: 31, venda: 1120 },
    { atendimentos: 189, producao: 11620, comissao: 4669, hist: [10200, 10900, 11000, 11300, 11150, 11620], ocup: 74.1, ret: 59, novos: 37, nota: 4.8, aval: 29, faltas: 5, un: 26, venda: 980 },
    { atendimentos: 162, producao: 9240, comissao: 3715, hist: [8100, 8400, 8900, 9500, 9380, 9240], ocup: 62.8, ret: 51, novos: 33, nota: 4.6, aval: 22, faltas: 4, un: 18, venda: 690 },
    { atendimentos: 124, producao: 7520, comissao: 3012, hist: [5200, 5900, 6400, 6900, 7100, 7520], ocup: 54.6, ret: 44, novos: 25, nota: 4.7, aval: 17, faltas: 5, un: 10, venda: 420 },
  ]
  const servicos = [
    ['Corte Degradê', 268, 55, 40],
    ['Corte Clássico', 250, 45, 40],
    ['Barba Completa', 280, 35, 40],
    ['Corte Infantil', 60, 35, 40],
    ['Pigmentação', 36, 60, 50],
    ['Sobrancelha', 102, 15, 30],
    ['Hidratação', 7, 40, 40],
  ] as const
  const comissoes: RelatoriosDeComissoes = {
    profissional: {
      ...base,
      kpis: { producao: 41860, comissao: 16807, pct: 40.2, casa: 25053, atendimentos: 689, producaoAnterior: 40350, comissaoAnterior: 16200 },
      meses: ['2026-05', '2026-06', '2026-07', '2026-08', '2026-09', '2026-10'],
      profissionais: PROF.map((p, i) => ({
        ...p,
        atendimentos: producao[i].atendimentos,
        producao: producao[i].producao,
        comissao: producao[i].comissao,
        pct: r2((producao[i].comissao / producao[i].producao) * 100),
        producaoAnterior: producao[i].hist[4],
        comissaoAnterior: r2(producao[i].hist[4] * 0.402),
        historico: producao[i].hist,
      })),
    },
    extrato: {
      ...base,
      profissionais: PROF.map((p, i) => ({ ...p, atendimentos: producao[i].atendimentos })),
      profissional: 'b2',
      totais: { atendimentos: 189, producao: 11620, comissao: 4669, peloPlano: 31 },
      linhas: [
        { id: 'a1', data: '2026-10-31', inicioMin: 600, clienteId: 'c5', cliente: 'Bruno Sales', plano: false, itens: [{ servicoId: 's1', nome: 'Corte Degradê', valor: 55, pct: 40, comissao: 22 }], valor: 55, comissao: 22 },
        {
          id: 'a2',
          data: '2026-10-31',
          inicioMin: 660,
          clienteId: 'c9',
          cliente: 'Marcos Vidal',
          plano: false,
          itens: [
            { servicoId: 's2', nome: 'Corte Clássico', valor: 45, pct: 40, comissao: 18 },
            { servicoId: 's3', nome: 'Barba Completa', valor: 35, pct: 40, comissao: 14 },
          ],
          valor: 80,
          comissao: 32,
        },
        { id: 'a3', data: '2026-10-30', inicioMin: 900, clienteId: 'c1', cliente: 'Thiago Prado', plano: true, itens: [{ servicoId: 's2', nome: 'Corte Clássico', valor: 45, pct: 40, comissao: 18 }], valor: 45, comissao: 18 },
        { id: 'a4', data: '2026-10-30', inicioMin: 960, clienteId: 'c7', cliente: 'Igor Mendes', plano: false, itens: [{ servicoId: 's5', nome: 'Pigmentação', valor: 60, pct: 50, comissao: 30 }], valor: 60, comissao: 30 },
      ],
    },
    servico: {
      ...base,
      servicos: servicos
        .map(([nome, q, preco, pct], i) => ({ servicoId: `s${i + 1}`, nome, quantidade: q, producao: q * preco, comissao: r2((q * preco * pct) / 100), casa: r2((q * preco * (100 - pct)) / 100), pct }))
        .sort((a, b) => b.casa - a.casa),
    },
    desempenho: {
      ...base,
      profissionais: PROF.map((p, i) => ({
        ...p,
        atendimentos: producao[i].atendimentos,
        producao: producao[i].producao,
        ticket: r2(producao[i].producao / producao[i].atendimentos),
        ocupacao: producao[i].ocup,
        retorno: producao[i].ret,
        novos: producao[i].novos,
        nota: producao[i].nota,
        avaliacoes: producao[i].aval,
        faltas: producao[i].faltas,
        produtosUnidades: producao[i].un,
        produtosReceita: producao[i].venda,
      })),
    },
  }

  const planos = [
    { id: 'p1', nome: 'Plano Clube', preco: 129, assinantes: 41, mrr: [4130, 4520, 4900, 5030, 5160, 5289], novas: 3, canceladas: 1, usos: 2.6, usado: 117, comissao: 47 },
    { id: 'p2', nome: 'Plano Barba', preco: 89, assinantes: 22, mrr: [1420, 1510, 1600, 1690, 1870, 1958], novas: 1, canceladas: 1, usos: 1.8, usado: 63, comissao: 25 },
    { id: 'p3', nome: 'Plano Ouro', preco: 236, assinantes: 11, mrr: [1870, 1950, 2060, 2180, 2370, 2596], novas: 1, canceladas: 0, usos: 4.1, usado: 262, comissao: 105 },
  ]
  const movimento = [
    [4, 1, 58],
    [6, 2, 62],
    [5, 1, 66],
    [4, 2, 68],
    [5, 2, 71],
    [5, 2, 74],
  ]
  const assinaturas: RelatoriosDeAssinaturas = {
    recorrente: {
      ...base,
      kpis: { mrr: 9843, mrrAnterior: 9400, ativos: 74, inadimplentes: 0, novas: 5, canceladas: 2, ativosNoInicio: 71, cancelamento: 2.8, mensalidadeMedia: 133.01 },
      planos: planos.map((p) => ({ id: p.id, nome: p.nome, ativo: true, ciclo: 'mensal', preco: p.preco, assinantes: p.assinantes, receita: p.mrr[5], novas: p.novas, canceladas: p.canceladas })),
      meses: ['2026-05', '2026-06', '2026-07', '2026-08', '2026-09', '2026-10'].map((mes, i) => ({
        mes,
        porPlano: Object.fromEntries(planos.map((p) => [p.id, p.mrr[i]])),
        entraram: movimento[i][0],
        sairam: movimento[i][1],
        fim: movimento[i][2],
      })),
    },
    cobrancas: {
      ...base,
      kpis: { pagas: { quantidade: 71, valor: 9230 }, emDia: 89.2, venceram: 74, atrasadas: { quantidade: 3, valor: 387 }, recusadas: 2, aReceber: { quantidade: 74, valor: 9843 } },
      atrasadas: [
        { assinaturaId: 'as1', clienteId: 'c11', nome: 'Sérgio Tavares', telefone: '(11) 98999-0101', plano: 'Plano Clube', valor: 129, cobrancas: 1, vencimento: '2026-10-25', dias: 6, situacao: 'recusada' },
        { assinaturaId: 'as2', clienteId: 'c12', nome: 'Paulo Mendes', telefone: '(11) 97412-3380', plano: 'Plano Clube', valor: 129, cobrancas: 1, vencimento: '2026-10-27', dias: 4, situacao: 'recusada' },
        { assinaturaId: 'as3', clienteId: 'c13', nome: 'Henrique Alves', telefone: '(11) 99812-7765', plano: 'Plano Clube', valor: 129, cobrancas: 1, vencimento: '2026-10-30', dias: 1, situacao: 'aguardando' },
      ],
      semanas: [
        { de: '2026-10-31', ate: '2026-11-06', quantidade: 21, valor: 2840 },
        { de: '2026-11-07', ate: '2026-11-13', quantidade: 23, valor: 3120 },
        { de: '2026-11-14', ate: '2026-11-20', quantidade: 17, valor: 2190 },
        { de: '2026-11-21', ate: '2026-11-27', quantidade: 13, valor: 1693 },
      ],
    },
    rentabilidade: {
      ...base,
      kpis: { assinantes: 74, sobraMedia: 83.93, acima: 9, usado: 10563, mensalidades: 9843 },
      planos: planos.map((p) => ({ id: p.id, nome: p.nome, assinantes: p.assinantes, mensalidade: p.preco, usos: p.usos, usado: p.usado, comissao: p.comissao, sobra: p.preco - p.comissao })),
      acima: [
        { assinaturaId: 'as4', clienteId: 'c1', nome: 'Thiago Prado', plano: 'Plano Ouro', paga: 236, usou: 330, usos: 6 },
        { assinaturaId: 'as5', clienteId: 'c2', nome: 'Samuel Braga', plano: 'Plano Ouro', paga: 236, usou: 305, usos: 5 },
        { assinaturaId: 'as6', clienteId: 'c3', nome: 'Felipe Costa', plano: 'Plano Clube', paga: 129, usou: 175, usos: 4 },
      ],
    },
    permanencia: {
      ...base,
      kpis: { permanenciaMeses: 7.4, continuam3: 80, continuam6: 71, valorPorAssinante: 984, assinaturas: 112 },
      coortes: [
        { mes: '2026-05', novos: 4, continuam: [100, 100, 75, 75, 75] },
        { mes: '2026-06', novos: 6, continuam: [100, 83.3, 83.3, 83.3, null] },
        { mes: '2026-07', novos: 5, continuam: [100, 100, 80, null, null] },
        { mes: '2026-08', novos: 4, continuam: [100, 75, null, null, null] },
        { mes: '2026-09', novos: 5, continuam: [100, null, null, null, null] },
        { mes: '2026-10', novos: 5, continuam: [null, null, null, null, null] },
      ],
    },
  }

  const produtos: RelatoriosDeProdutos = {
    vendas: {
      ...base,
      kpis: { receita: 3210, receitaAnterior: 2800, unidades: 85, lucro: 1676, comandasComProduto: 14.2 },
      produtos: [
        { id: 'pr1', nome: 'Pomada Matte', unidades: 34, receita: 1530, lucro: 782 },
        { id: 'pr2', nome: 'Óleo para barba', unidades: 18, receita: 702, lucro: 378 },
        { id: 'pr3', nome: 'Shampoo para barba', unidades: 15, receita: 450, lucro: 240 },
        { id: 'pr4', nome: 'Balm hidratante', unidades: 12, receita: 348, lucro: 192 },
        { id: 'pr5', nome: 'Cera modeladora', unidades: 6, receita: 180, lucro: 84 },
      ],
      meses: [
        { mes: '2026-05', receita: 2600 },
        { mes: '2026-06', receita: 2900 },
        { mes: '2026-07', receita: 2700 },
        { mes: '2026-08', receita: 3100 },
        { mes: '2026-09', receita: 2800 },
        { mes: '2026-10', receita: 3210 },
      ],
    },
    estoque: {
      ...base,
      kpis: { valorCusto: 4870, valorVenda: 8940, abaixo: 3, zerados: 1, comprarCusto: 1180, produtos: 14 },
      diasMedia: 90,
      diasCompra: 30,
      produtos: [
        { id: 'pr2', nome: 'Óleo para barba', categoria: 'revenda', quantidade: 0, minimo: 5, custo: 18, venda: 39, porDia: 0.6, dura: 0, comprar: 18, situacao: 'zerado' },
        { id: 'pr1', nome: 'Pomada Matte', categoria: 'revenda', quantidade: 6, minimo: 10, custo: 22, venda: 45, porDia: 1.1, dura: 5, comprar: 27, situacao: 'abaixo' },
        { id: 'pr4', nome: 'Balm hidratante', categoria: 'revenda', quantidade: 3, minimo: 5, custo: 13, venda: 29, porDia: 0.4, dura: 7, comprar: 9, situacao: 'abaixo' },
        { id: 'in1', nome: 'Lâminas descartáveis', categoria: 'insumo', quantidade: 40, minimo: 100, custo: 2.2, venda: null, porDia: 0, dura: null, comprar: 60, situacao: 'abaixo' },
        { id: 'pr3', nome: 'Shampoo para barba', categoria: 'revenda', quantidade: 14, minimo: 6, custo: 14, venda: 30, porDia: 0.5, dura: 28, comprar: 1, situacao: 'ok' },
        { id: 'pr5', nome: 'Cera modeladora', categoria: 'revenda', quantidade: 20, minimo: 4, custo: 16, venda: 30, porDia: 0.2, dura: 100, comprar: 0, situacao: 'sobrando' },
      ],
    },
    margem: {
      ...base,
      kpis: { margemMedia: 52.2, semPreco: 1, margemBaixa: 1, limite: 40 },
      produtos: [
        { id: 'pr1', nome: 'Pomada Matte', custo: 22, venda: 45, margem: 51.1, unidades: 34, lucro: 782, situacao: null },
        { id: 'pr2', nome: 'Óleo para barba', custo: 18, venda: 39, margem: 53.8, unidades: 18, lucro: 378, situacao: null },
        { id: 'pr3', nome: 'Shampoo para barba', custo: 14, venda: 30, margem: 53.3, unidades: 15, lucro: 240, situacao: null },
        { id: 'pr4', nome: 'Balm hidratante', custo: 13, venda: 29, margem: 55.2, unidades: 12, lucro: 192, situacao: null },
        { id: 'pr5', nome: 'Cera modeladora', custo: 16, venda: 30, margem: 46.7, unidades: 6, lucro: 84, situacao: null },
        { id: 'pr6', nome: 'Pente de madeira', custo: 12, venda: 18, margem: 33.3, unidades: 0, lucro: 0, situacao: 'margem_baixa' },
        { id: 'pr7', nome: 'Gel fixador', custo: 11, venda: null, margem: null, unidades: 0, lucro: 0, situacao: 'sem_preco' },
      ],
    },
    parados: {
      ...base,
      kpis: { produtos: 4, valor: 820, dias: 60 },
      produtos: [
        { id: 'pr8', nome: 'Perfume capilar', quantidade: 7, custo: 38, parado: 266, ultimaVenda: null, dias: 106 },
        { id: 'pr9', nome: 'Kit presente', quantidade: 4, custo: 65, parado: 260, ultimaVenda: '2026-08-21', dias: 71 },
        { id: 'pr10', nome: 'Escova de barba', quantidade: 6, custo: 25, parado: 150, ultimaVenda: '2026-08-29', dias: 63 },
        { id: 'pr6', nome: 'Pente de madeira', quantidade: 12, custo: 12, parado: 144, ultimaVenda: '2026-07-29', dias: 94 },
      ],
    },
    equipe: {
      ...base,
      profissionais: PROF.map((p, i) => ({
        ...p,
        unidades: producao[i].un,
        receita: producao[i].venda,
        comandas: producao[i].atendimentos,
        comandasComProduto: Math.round(producao[i].atendimentos * [0.14, 0.13, 0.11, 0.08][i]),
        pct: [14, 13, 11, 8][i],
      })),
    },
  }

  return { faturamento, ocupacao, comissoes, assinaturas, produtos }
}

const GRUPOS: GrupoDoPainel[] = ['faturamento', 'ocupacao', 'comissoes', 'assinaturas', 'produtos']

export const relatoriosPainelHandlers = GRUPOS.map((grupo) =>
  http.get(`/api/relatorios/${grupo}/:id`, async ({ params, request }) => {
    await delay(250)
    const doGrupo = relatoriosPainelDeExemplo()[grupo] as unknown as Record<string, Record<string, unknown>>
    const dados = doGrupo[String(params.id)]
    if (!dados) return HttpResponse.json({ message: 'Relatório não encontrado.' }, { status: 404 })
    const url = new URL(request.url)
    const periodo = { de: url.searchParams.get('de'), ate: url.searchParams.get('ate') }
    // Extrato: a escolha do profissional muda o título; as linhas do exemplo são as mesmas.
    const profissional = url.searchParams.get('profissional')
    return HttpResponse.json({ ...dados, periodo, ...(grupo === 'comissoes' && params.id === 'extrato' && profissional ? { profissional } : {}) })
  }),
)
