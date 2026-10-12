import type { RespostaBase } from '../api'

export type ComissoesId = 'profissional' | 'extrato' | 'servico' | 'desempenho'

export interface PorProfissional extends RespostaBase {
  kpis: { producao: number; comissao: number; pct: number | null; casa: number; atendimentos: number; producaoAnterior: number; comissaoAnterior: number }
  /** Meses do histórico ("2026-05"…), na ordem das colunas de `historico`. */
  meses: string[]
  profissionais: {
    id: string
    nome: string
    atendimentos: number
    producao: number
    comissao: number
    pct: number | null
    producaoAnterior: number
    comissaoAnterior: number
    historico: number[]
  }[]
}

export interface ItemDoExtrato {
  servicoId: string | null
  nome: string
  valor: number
  pct: number
  comissao: number
}

export interface Extrato extends RespostaBase {
  profissionais: { id: string; nome: string; atendimentos: number }[]
  profissional: string | null
  totais: { atendimentos: number; producao: number; comissao: number; peloPlano: number }
  linhas: { id: string; data: string; inicioMin: number; clienteId: string | null; cliente: string; plano: boolean; itens: ItemDoExtrato[]; valor: number; comissao: number }[]
}

export interface PorServico extends RespostaBase {
  servicos: { servicoId: string | null; nome: string; quantidade: number; producao: number; comissao: number; casa: number; pct: number | null }[]
}

export interface Desempenho extends RespostaBase {
  profissionais: {
    id: string
    nome: string
    atendimentos: number
    producao: number
    ticket: number | null
    ocupacao: number | null
    retorno: number | null
    novos: number
    nota: number | null
    avaliacoes: number
    faltas: number
    produtosUnidades: number
    produtosReceita: number
  }[]
}

export interface RelatoriosDeComissoes {
  profissional: PorProfissional
  extrato: Extrato
  servico: PorServico
  desempenho: Desempenho
}
