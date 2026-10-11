import { http, HttpResponse } from 'msw'
import { addDays, format, subMonths } from 'date-fns'
import type { ChameDeVolta, RelatoriosDeClientes } from '@/features/relatorios/clientes/api'

/*
 * Demo de Relatórios › Clientes (dev sem backend): números de exemplo, com os
 * clientes da demo para os links abrirem as fichas. O backend calcula tudo dos
 * dados reais (App\Support\Relatorios\RelatoriosDeClientes).
 */

const hoje = new Date()
const dia = (diasAtras: number) => format(addDays(hoje, -diasAtras), 'yyyy-MM-dd')
const mes = (mesesAtras: number) => format(subMonths(hoje, mesesAtras), 'yyyy-MM')
const meses6 = [5, 4, 3, 2, 1, 0].map(mes)

const chamados: Record<string, string> = {}

function chame(): ChameDeVolta['clientes'] {
  const base: Omit<ChameDeVolta['clientes'][number], 'chamadoEm'>[] = [
    { id: 'c5', nome: 'Bruno Sales', telefone: '(11) 98123-4410', grupo: 'em_risco', assinante: false, plano: null, costumeDias: 15, costumeProprio: true, semVirDias: 34, ultimaVisita: dia(34), servico: 'Corte Degradê', profissional: 'Diego Nunes', gastoMensal: 112 },
    { id: 'c9', nome: 'Marcos Vidal', telefone: '(11) 97654-0021', grupo: 'atrasados', assinante: false, plano: null, costumeDias: 21, costumeProprio: true, semVirDias: 27, ultimaVisita: dia(27), servico: 'Corte + Barba', profissional: 'Rafael Torres', gastoMensal: 98 },
    { id: 'c11', nome: 'Renan Duarte', telefone: '(11) 99001-2210', grupo: 'em_risco', assinante: false, plano: null, costumeDias: 28, costumeProprio: true, semVirDias: 61, ultimaVisita: dia(61), servico: 'Corte Clássico', profissional: 'Caio Martins', gastoMensal: 64 },
    { id: 'c2', nome: 'Felipe Costa', telefone: '(11) 98777-3201', grupo: 'atrasados', assinante: false, plano: null, costumeDias: 14, costumeProprio: true, semVirDias: 19, ultimaVisita: dia(19), servico: 'Barba Completa', profissional: 'Rafael Torres', gastoMensal: 76 },
    { id: 'c14', nome: 'Gustavo Reis', telefone: '(11) 96541-8890', grupo: 'atrasados', assinante: false, plano: null, costumeDias: 30, costumeProprio: false, semVirDias: 36, ultimaVisita: dia(36), servico: 'Corte Infantil', profissional: 'André Luz', gastoMensal: 41 },
    { id: 'c4', nome: 'Henrique Alves', telefone: '(11) 99812-7765', grupo: 'assinantes', assinante: true, plano: 'Plano Clube', costumeDias: 12, costumeProprio: true, semVirDias: 41, ultimaVisita: dia(41), servico: 'Corte Clássico', profissional: 'Rafael Torres', gastoMensal: 129 },
    { id: 'c12', nome: 'Otávio Lima', telefone: '(11) 98444-1100', grupo: 'sumiram', assinante: false, plano: null, costumeDias: 35, costumeProprio: true, semVirDias: 118, ultimaVisita: dia(118), servico: 'Corte + Barba', profissional: 'Diego Nunes', gastoMensal: 52 },
    { id: 'c15', nome: 'Caetano Brito', telefone: '(11) 97333-5521', grupo: 'sumiram', assinante: false, plano: null, costumeDias: 30, costumeProprio: false, semVirDias: 204, ultimaVisita: dia(204), servico: 'Corte Clássico', profissional: 'Caio Martins', gastoMensal: 18 },
  ]
  return base.map((c) => ({ ...c, chamadoEm: chamados[c.id] ?? null }))
}

/** Também usado como fixture nos testes da tela. */
export function relatoriosClientesDeExemplo(): RelatoriosDeClientes {
  const periodo = { de: format(new Date(hoje.getFullYear(), hoje.getMonth(), 1), 'yyyy-MM-dd'), ate: format(hoje, 'yyyy-MM-dd') }
  const comum = { periodo, referencia: periodo.ate }
  const lista = chame()
  return {
    panorama: {
      ...comum,
      kpis: { ativos90: 412, ativos90Anterior: 389, novos: 38, novosAnterior: 29, retorno60: 54, frequenciaDias: 24, gastoMedio: 78.4, atendidos: 249 },
      meses: meses6.map((m, i) => ({ mes: m, recorrentes: [198, 204, 221, 230, 236, 249][i], novos: [24, 31, 27, 35, 29, 38][i], reativados: [9, 12, 8, 14, 11, 16][i] })),
      carteira: { total: 623, ativos: 348, emRisco: 64, inativos: 89, perdidos: 122, gastoMensalAtivos: 78.4, gastoMensalEmRisco: 81.2 },
    },
    retencao: {
      ...comum,
      kpis: { retorno30: 41, retorno60: 54, retorno90: 63, diasAteSegunda: 27 },
      coortes: meses6.map((m, i) => ({ mes: m, novos: [31, 37, 33, 42, 29, 38][i], retorno: [[58, 47, 41, 38, 35], [61, 50, 44, 40], [55, 46, 39], [63, 52], [57], []][i] })),
      frequencia: [
        { faixa: '1 visita', clientes: 96 },
        { faixa: '2 a 3', clientes: 118 },
        { faixa: '4 a 6', clientes: 132 },
        { faixa: '7 a 12', clientes: 104 },
        { faixa: '13 ou mais', clientes: 47 },
      ],
      porProfissional: [
        { nome: 'Rafael Torres', novos: 41, voltaram: 28, pct: 68.3 },
        { nome: 'Diego Nunes', novos: 37, voltaram: 22, pct: 59.5 },
        { nome: 'Caio Martins', novos: 33, voltaram: 17, pct: 51.5 },
        { nome: 'André Luz', novos: 25, voltaram: 11, pct: 44 },
      ],
    },
    chame: {
      ...comum,
      kpis: { paraChamar: lista.filter((c) => (c.grupo === 'atrasados' || c.grupo === 'em_risco') && !c.chamadoEm).length, gastoParado: 391, voltaramAposContato: 37, chamados30: 12 + Object.keys(chamados).length },
      contagem: {
        atrasados: lista.filter((c) => c.grupo === 'atrasados').length,
        em_risco: lista.filter((c) => c.grupo === 'em_risco').length,
        sumiram: lista.filter((c) => c.grupo === 'sumiram').length,
        assinantes: lista.filter((c) => c.assinante).length,
        chamados: lista.filter((c) => c.chamadoEm).length,
      },
      chamadoRecenteDias: 7,
      clientes: lista,
    },
    valor: {
      ...comum,
      kpis: { ticketMedio: 62.9, gastoMedio12m: 714, concentracaoTop20: 49, vipQtd: 28, vipCorte: 1500, clientesComGasto: 412 },
      curva: [0, 31, 49, 61, 70, 78, 84, 89, 93, 97, 100],
      faixas: [
        { faixa: 'Até R$ 200', clientes: 141 },
        { faixa: 'R$ 200 a 600', clientes: 132 },
        { faixa: 'R$ 600 a 1.000', clientes: 79 },
        { faixa: 'R$ 1.000 a 1.500', clientes: 32 },
        { faixa: 'Acima de R$ 1.500', clientes: 28 },
      ],
      ranking: [
        { id: 'c1', nome: 'Thiago Prado', visitas: 4, gasto: 318, ticket: 79.5, ultimaVisita: dia(2), plano: 'Plano Clube' },
        { id: 'c20', nome: 'Rodrigo Faria', visitas: 3, gasto: 276, ticket: 92, ultimaVisita: dia(0), plano: null },
        { id: 'c6', nome: 'Samuel Braga', visitas: 5, gasto: 251, ticket: 50.2, ultimaVisita: dia(6), plano: 'Plano Barba' },
        { id: 'c16', nome: 'Vitor Hugo', visitas: 2, gasto: 224, ticket: 112, ultimaVisita: dia(9), plano: null },
        { id: 'c13', nome: 'Pedro Zanetti', visitas: 3, gasto: 198, ticket: 66, ultimaVisita: dia(4), plano: null },
        { id: 'c3', nome: 'Lucas Ferreira', visitas: 4, gasto: 187, ticket: 46.75, ultimaVisita: dia(1), plano: 'Plano Clube' },
      ],
    },
    segmentos: {
      ...comum,
      total: 623,
      inicioEm: format(addDays(new Date(hoje.getFullYear(), hoje.getMonth(), 1), -1), 'yyyy-MM-dd'),
      segmentos: [
        { id: 'campeoes', nome: 'Campeões', clientes: 46, inicio: 41, pctBase: 7.4, pctReceita: 27, lista: [{ id: 'c1', nome: 'Thiago Prado', telefone: '(11) 98712-4432', semVirDias: 2, visitas12: 26, gasto12: 1980 }, { id: 'c6', nome: 'Samuel Braga', telefone: '(11) 99102-3381', semVirDias: 6, visitas12: 22, gasto12: 1640 }] },
        { id: 'fieis', nome: 'Fiéis', clientes: 118, inicio: 121, pctBase: 18.9, pctReceita: 31, lista: [{ id: 'c13', nome: 'Pedro Zanetti', telefone: '(11) 98833-0012', semVirDias: 4, visitas12: 12, gasto12: 820 }] },
        { id: 'novos', nome: 'Novos promissores', clientes: 52, inicio: 44, pctBase: 8.3, pctReceita: 6, lista: [{ id: 'c17', nome: 'Igor Mendes', telefone: '(11) 97111-2233', semVirDias: 9, visitas12: 2, gasto12: 110 }] },
        { id: 'ocasionais', nome: 'Ocasionais', clientes: 49, inicio: 52, pctBase: 7.9, pctReceita: 5, lista: [{ id: 'c19', nome: 'Léo Sampaio', telefone: '(11) 96222-1188', semVirDias: 38, visitas12: 2, gasto12: 140 }] },
        { id: 'atencao', nome: 'Precisam de atenção', clientes: 87, inicio: 79, pctBase: 14, pctReceita: 13, lista: [{ id: 'c9', nome: 'Marcos Vidal', telefone: '(11) 97654-0021', semVirDias: 27, visitas12: 14, gasto12: 1180 }] },
        { id: 'em_risco', nome: 'Em risco', clientes: 64, inicio: 70, pctBase: 10.3, pctReceita: 9, lista: [{ id: 'c5', nome: 'Bruno Sales', telefone: '(11) 98123-4410', semVirDias: 34, visitas12: 18, gasto12: 1344 }] },
        { id: 'hibernando', nome: 'Hibernando', clientes: 207, inicio: 199, pctBase: 33.2, pctReceita: 9, lista: [{ id: 'c15', nome: 'Caetano Brito', telefone: '(11) 97333-5521', semVirDias: 204, visitas12: 1, gasto12: 55 }] },
      ],
    },
    preferencias: {
      ...comum,
      kpis: { atendimentos: 672, fidelidadeProfissional: 72, antecedenciaDias: 2.6, mesmoDia: 21, comAdicional: 29 },
      calor: {
        faixas: ['Até 11h', '11h às 14h', '14h às 17h', 'Depois das 17h'],
        dias: [[0, 0, 0, 0], [0, 0, 0, 0], [38, 22, 31, 64], [41, 26, 35, 70], [44, 30, 39, 77], [52, 41, 58, 94], [96, 88, 72, 40]],
      },
      servicos: [
        { nome: 'Corte + Barba', atendimentos: 212, novos: 19 },
        { nome: 'Corte Degradê', atendimentos: 168, novos: 14 },
        { nome: 'Corte Clássico', atendimentos: 141, novos: 9 },
        { nome: 'Barba Completa', atendimentos: 97, novos: 4 },
        { nome: 'Corte Infantil', atendimentos: 54, novos: 6 },
      ],
      profissionais: [
        { nome: 'Rafael Torres', clientesAtivos: 138, fieis: 81, novos: 12, retorno60: 68.3 },
        { nome: 'Diego Nunes', clientesAtivos: 117, fieis: 74, novos: 10, retorno60: 59.5 },
        { nome: 'Caio Martins', clientesAtivos: 96, fieis: 66, novos: 9, retorno60: 51.5 },
        { nome: 'André Luz', clientesAtivos: 61, fieis: 58, novos: 7, retorno60: 44 },
      ],
    },
    faltas: {
      ...comum,
      kpis: { faltas: 17, faltasAnterior: 21, taxa: 4.1, cancelamentos: 38, cancelTardios: 11, sinaisRetidos: 3, valorPerdido: 1240, remarcacoes: 46, remarcacoesPct: 6.8, bloqueados: 2, prazoHoras: 2 },
      porDia: [0, 0, 2, 3, 2, 4, 6],
      meses: meses6.map((m, i) => ({ mes: m, taxa: [6.2, 5.8, 5.1, 4.9, 4.6, 4.1][i], agendamentos: [610, 640, 655, 688, 702, 415][i] })),
      sinal: [
        { grupo: 'Com sinal pago', agendamentos: 128, taxa: 0.8 },
        { grupo: 'Assinantes', agendamentos: 96, taxa: 2.1 },
        { grupo: 'Sem sinal', agendamentos: 191, taxa: 7.3 },
      ],
      clientes: [
        { id: 'c5', nome: 'Bruno Sales', telefone: '(11) 98123-4410', faltas: 3, cancelTardios: 1, remarcacoes: 2, ultima: { tipo: 'faltas', data: dia(11) }, situacao: 'bloqueado' },
        { id: 'c11', nome: 'Renan Duarte', telefone: '(11) 99001-2210', faltas: 2, cancelTardios: 2, remarcacoes: 1, ultima: { tipo: 'cancelTardios', data: dia(6) }, situacao: 'sinal' },
        { id: 'c17', nome: 'Igor Mendes', telefone: '(11) 97111-2233', faltas: 2, cancelTardios: 0, remarcacoes: 4, ultima: { tipo: 'faltas', data: dia(3) }, situacao: 'sinal' },
        { id: 'c15', nome: 'Caetano Brito', telefone: '(11) 97333-5521', faltas: 1, cancelTardios: 1, remarcacoes: 3, ultima: { tipo: 'remarcacoes', data: dia(1) }, situacao: 'normal' },
      ],
    },
    assinantes: {
      ...comum,
      kpis: { ativos: 74, novos: 5, cancelados: 2, usoMedio: 68, semUsar: 9, atrasadas: 3, valorAtrasado: 387, permanenciaMeses: 7.4 },
      faixasUso: [
        { faixa: 'Não usou', assinantes: 9 },
        { faixa: 'Até 25%', assinantes: 7 },
        { faixa: '26% a 50%', assinantes: 13 },
        { faixa: '51% a 75%', assinantes: 19 },
        { faixa: '76% a 100%', assinantes: 26 },
      ],
      planos: [
        { nome: 'Plano Clube', ativos: 41, usoMedio: 74, cancelados: 1 },
        { nome: 'Plano Barba', ativos: 22, usoMedio: 61, cancelados: 1 },
        { nome: 'Plano Ouro', ativos: 11, usoMedio: 59, cancelados: 0 },
      ],
      atencao: [
        { assinaturaId: 'a3', clienteId: 'c8', nome: 'Sérgio Tavares', telefone: '(11) 98999-0101', plano: 'Plano Clube', usados: 3, limite: 4, semVirDias: 5, situacao: 'cobranca_atrasada' },
        { assinaturaId: 'a1', clienteId: 'c4', nome: 'Henrique Alves', telefone: '(11) 99812-7765', plano: 'Plano Clube', usados: 0, limite: 4, semVirDias: 41, situacao: 'nao_usa' },
        { assinaturaId: 'a2', clienteId: 'c10', nome: 'João Pedro Ramos', telefone: '(11) 97222-4455', plano: 'Plano Barba', usados: 1, limite: 4, semVirDias: 26, situacao: 'pouco_uso' },
      ],
    },
    fidelidade: {
      ...comum,
      ativa: true,
      meta: 10,
      kpis: { selosNoPeriodo: 286, cartoesCompletos: 5, perto: 4, comCartao: 318, creditosTotal: 640, creditosClientes: 12 },
      completos: [{ id: 'c13', nome: 'Pedro Zanetti', telefone: '(11) 98833-0012', selos: 10, faltam: 0, semVirDias: 4 }],
      perto: [
        { id: 'c1', nome: 'Thiago Prado', telefone: '(11) 98712-4432', selos: 9, faltam: 1, semVirDias: 2 },
        { id: 'c3', nome: 'Lucas Ferreira', telefone: '(11) 96655-4433', selos: 9, faltam: 1, semVirDias: 20 },
        { id: 'c7', nome: 'Carlos Menezes', telefone: '(11) 95544-3322', selos: 8, faltam: 2, semVirDias: 8 },
      ],
      creditos: [
        { id: 'c11', nome: 'Renan Duarte', telefone: '(11) 99001-2210', creditos: 110, semVirDias: 61 },
        { id: 'c17', nome: 'Igor Mendes', telefone: '(11) 97111-2233', creditos: 85, semVirDias: 9 },
      ],
    },
    satisfacao: {
      ...comum,
      kpis: { media: 4.8, mediaGeral: 4.8, totalGeral: 312, avaliacoes: 41, pctAvaliados: 16, baixas: 3 },
      distribuicao: [
        { estrelas: 5, avaliacoes: 33 },
        { estrelas: 4, avaliacoes: 5 },
        { estrelas: 3, avaliacoes: 2 },
        { estrelas: 2, avaliacoes: 1 },
        { estrelas: 1, avaliacoes: 0 },
      ],
      profissionais: [
        { nome: 'Rafael Torres', media: 4.9, avaliacoes: 14 },
        { nome: 'Diego Nunes', media: 4.8, avaliacoes: 12 },
        { nome: 'Caio Martins', media: 4.6, avaliacoes: 9 },
        { nome: 'André Luz', media: 4.5, avaliacoes: 6 },
      ],
      comentarios: [
        { id: 'av1', clienteId: 'c13', cliente: 'Pedro Zanetti', telefone: '(11) 98833-0012', profissional: 'Diego Nunes', estrelas: 5, comentario: 'Atendimento rápido e o degradê ficou perfeito. Já marquei o próximo.', data: dia(3) },
        { id: 'av2', clienteId: 'c1', cliente: 'Thiago Prado', telefone: '(11) 98712-4432', profissional: 'Rafael Torres', estrelas: 5, comentario: 'Melhor barba da região. O Rafael é muito cuidadoso.', data: dia(9) },
      ],
      baixas: [
        { id: 'av3', clienteId: 'c15', cliente: 'Caetano Brito', telefone: '(11) 97333-5521', profissional: 'Caio Martins', estrelas: 2, comentario: 'Esperei 25 minutos além do horário marcado.', data: dia(6) },
      ],
    },
    espera: {
      ...comum,
      kpis: { pedidos: 58, atendidos: 36, pctAtendidos: 62.1, avisados: 71, semHorario: 22 },
      porDia: [0, 0, 5, 6, 8, 15, 24],
      porPeriodo: [
        { nome: 'Manhã', pedidos: 14 },
        { nome: 'Tarde', pedidos: 19 },
        { nome: 'Noite', pedidos: 17 },
        { nome: 'Qualquer horário', pedidos: 8 },
      ],
      porProfissional: [
        { nome: 'Rafael Torres', pedidos: 21 },
        { nome: 'Qualquer profissional', pedidos: 17 },
        { nome: 'Diego Nunes', pedidos: 12 },
        { nome: 'Caio Martins', pedidos: 8 },
      ],
      pendentes: [
        { id: 'le1', clienteId: 'c19', cliente: 'Léo Sampaio', telefone: '(11) 96222-1188', data: format(addDays(hoje, 2), 'yyyy-MM-dd'), periodo: 'Manhã', servico: 'Corte Degradê', profissional: 'Rafael Torres', status: 'aguardando' },
        { id: 'le2', clienteId: 'c16', cliente: 'Vitor Hugo', telefone: '(11) 95111-2020', data: format(addDays(hoje, 3), 'yyyy-MM-dd'), periodo: 'Noite', servico: null, profissional: null, status: 'avisado' },
      ],
    },
    cadastro: {
      ...comum,
      kpis: { total: 623, telefoneVerificado: 82, comTelefone: 96, comEmail: 64, comCpf: 41, incompletos: 31, duplicados: 2 },
      incompletos: [
        { id: 'c18', nome: 'Davi & Miguel Rocha', falta: ['e-mail'], desde: dia(40), visitas: 3 },
        { id: 'c19', nome: 'Léo Sampaio', falta: ['e-mail'], desde: dia(75), visitas: 4 },
      ],
      duplicados: [
        {
          motivo: 'nome',
          clientes: [
            { id: 'c3', nome: 'Lucas Ferreira', telefone: '(11) 96655-4433', visitas: 21 },
            { id: 'c3b', nome: 'Lucas  Ferreira', telefone: '(11) 96655-0000', visitas: 1 },
          ],
        },
      ],
    },
  }
}

export const relatoriosClientesHandlers = [
  http.get('/api/relatorios/clientes/:relatorio', ({ params }) => {
    const todos = relatoriosClientesDeExemplo()
    const id = params.relatorio as keyof RelatoriosDeClientes
    return id in todos ? HttpResponse.json(todos[id]) : HttpResponse.json({ message: 'Relatório não encontrado.' }, { status: 404 })
  }),
  http.post('/api/relatorios/clientes/contatos', async ({ request }) => {
    const { clienteId } = (await request.json()) as { clienteId: string }
    chamados[clienteId] = new Date().toISOString()
    return HttpResponse.json({ clienteId, chamadoEm: chamados[clienteId] }, { status: 201 })
  }),
]
