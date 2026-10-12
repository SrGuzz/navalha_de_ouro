import type { RespostaBase } from '../api'

export type FaturamentoId = 'resumo' | 'lucro' | 'diario' | 'itens' | 'formas' | 'caixa' | 'receber'

export interface Composicao {
  receita: number
  servicosBalcao: number
  servicosSite: number
  produtos: number
  mensalidades: number
  estornos: number
}

export interface Resumo extends RespostaBase {
  kpis: Composicao & { ticketMedio: number | null; vendas: number }
  anterior: Composicao
  meses: (Composicao & { mes: string })[]
}

export interface ResultadoDoPeriodo {
  receita: number
  comissoes: number
  despesas: number
  lucro: number
  margem: number | null
}

export interface Lucro extends RespostaBase {
  kpis: ResultadoDoPeriodo & { lucroAnterior: number; receitaAnterior: number }
  receita: Composicao
  despesas: { categoria: string; valor: number; quantidade: number }[]
  /** Despesas lançadas para depois de hoje (período em andamento). */
  depois: { quantidade: number; valor: number }
  /** Fixas ativas que ainda não entraram no mês (só com um mês inteiro). */
  fixasPendentes: { mes: string | null; quantidade: number; valor: number }
  /** Nenhuma despesa lançada ainda na barbearia. */
  semDespesas: boolean
  meses: (ResultadoDoPeriodo & { mes: string })[]
}

export interface DiaDeFaturamento {
  dia: string
  semana: number
  aberto: boolean
  /** null = dia que ainda não chegou. */
  valor: number | null
}

export interface Diario extends RespostaBase {
  kpis: {
    total: number
    mediaDiaAberto: number | null
    diasAbertos: number
    melhor: DiaDeFaturamento | null
    pior: DiaDeFaturamento | null
    /** Só com o período em andamento. */
    projecao: number | null
  }
  dias: DiaDeFaturamento[]
  anterior: { dia: string; valor: number }[]
  porSemana: { semana: number; valor: number; dias: number }[]
}

export interface ItemVendido {
  nome: string
  quantidade: number
  receita: number
}

export interface Itens extends RespostaBase {
  servicos: ItemVendido[]
  produtos: ItemVendido[]
  cobertos: { quantidade: number; valor: number }
  comAdicional: number | null
  combinacoes: { nome: string; vezes: number }[]
}

export type OrigemRecebimento = 'balcao' | 'site' | 'mensalidade'

export interface Formas extends RespostaBase {
  formas: { origem: OrigemRecebimento; forma: string; valor: number; quantidade: number }[]
  total: number
  estornos: { valor: number; quantidade: number }
}

export interface Fechamento {
  id: string
  abertoEm: string | null
  fechadoEm: string
  abertoPor: string | null
  fechadoPor: string | null
  inicial: number
  dinheiro: number
  esperado: number | null
  contado: number | null
  diferenca: number | null
  observacao: string | null
}

export interface Caixa extends RespostaBase {
  kpis: {
    fechamentos: number
    comDiferenca: number
    somaDiferencas: number
    sangrias: { valor: number; quantidade: number }
    suprimentos: { valor: number; quantidade: number }
    abertos: number
  }
  fechamentos: Fechamento[]
  movimentos: { id: string; dia: string; tipo: 'sangria' | 'suprimento'; motivo: string | null; por: string | null; valor: number }[]
}

export type Receber = RespostaBase &
  (
    | { emAndamento: false }
    | {
        emAndamento: true
        desde: string
        kpis: {
          recebido: number
          horarios: { quantidade: number; valor: number }
          mensalidades: { quantidade: number; valor: number }
          pixAguardando: { quantidade: number; valor: number }
          taxaFaltas: number
          previsto: number
          fechamento: number
        }
        semanas: { de: string; ate: string; horarios: number; valor: number }[]
      }
  )

export interface RelatoriosDeFaturamento {
  resumo: Resumo
  lucro: Lucro
  diario: Diario
  itens: Itens
  formas: Formas
  caixa: Caixa
  receber: Receber
}
