import type { RespostaBase } from '../api'

export type ProdutosId = 'vendas' | 'estoque' | 'margem' | 'parados' | 'equipe'

export interface Vendas extends RespostaBase {
  kpis: { receita: number; receitaAnterior: number; unidades: number; lucro: number; comandasComProduto: number | null }
  /** Lucro pelo custo atual do cadastro (null = item sem produto cadastrado). */
  produtos: { id: string | null; nome: string; unidades: number; receita: number; lucro: number | null }[]
  meses: { mes: string; receita: number }[]
}

export type SituacaoEstoque = 'zerado' | 'abaixo' | 'ok' | 'sobrando'

export interface Estoque extends RespostaBase {
  kpis: { valorCusto: number; valorVenda: number; abaixo: number; zerados: number; comprarCusto: number; produtos: number }
  produtos: {
    id: string
    nome: string
    categoria: 'revenda' | 'insumo'
    quantidade: number
    minimo: number
    custo: number
    venda: number | null
    /** Unidades vendidas por dia (média dos últimos `diasMedia` dias). */
    porDia: number
    /** Dias que o estoque dura nesse ritmo (null = não vende). */
    dura: number | null
    comprar: number
    situacao: SituacaoEstoque
  }[]
  diasMedia: number
  diasCompra: number
}

export interface Margem extends RespostaBase {
  kpis: { margemMedia: number | null; semPreco: number; margemBaixa: number; limite: number }
  produtos: { id: string; nome: string; custo: number; venda: number | null; margem: number | null; unidades: number; lucro: number; situacao: 'sem_preco' | 'margem_baixa' | null }[]
}

export interface Parados extends RespostaBase {
  kpis: { produtos: number; valor: number; dias: number }
  produtos: { id: string; nome: string; quantidade: number; custo: number; parado: number; ultimaVenda: string | null; dias: number | null }[]
}

export interface Equipe extends RespostaBase {
  profissionais: { id: string; nome: string; unidades: number; receita: number; comandas: number; comandasComProduto: number; pct: number | null }[]
}

export interface RelatoriosDeProdutos {
  vendas: Vendas
  estoque: Estoque
  margem: Margem
  parados: Parados
  equipe: Equipe
}
