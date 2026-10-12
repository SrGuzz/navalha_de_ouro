import type { RespostaBase } from '../api'

export type AssinaturasId = 'recorrente' | 'cobrancas' | 'rentabilidade' | 'permanencia'

export interface Recorrente extends RespostaBase {
  kpis: {
    mrr: number
    mrrAnterior: number
    ativos: number
    inadimplentes: number
    novas: number
    canceladas: number
    ativosNoInicio: number
    cancelamento: number | null
    mensalidadeMedia: number | null
  }
  planos: { id: string; nome: string; ativo: boolean; ciclo: string; preco: number; assinantes: number; receita: number; novas: number; canceladas: number }[]
  /** `porPlano`: receita recorrente de cada plano (pelo id) no fim do mês. */
  meses: { mes: string; porPlano: Record<string, number>; entraram: number; sairam: number; fim: number }[]
}

export interface Cobrancas extends RespostaBase {
  kpis: {
    pagas: { quantidade: number; valor: number }
    emDia: number | null
    venceram: number
    atrasadas: { quantidade: number; valor: number }
    recusadas: number
    aReceber: { quantidade: number; valor: number }
  }
  atrasadas: {
    assinaturaId: string
    clienteId: string | null
    nome: string
    telefone: string | null
    plano: string
    valor: number | null
    cobrancas: number
    vencimento: string | null
    dias: number | null
    situacao: 'recusada' | 'aguardando' | 'inadimplente'
  }[]
  semanas: { de: string; ate: string; quantidade: number; valor: number }[]
}

export interface Rentabilidade extends RespostaBase {
  kpis: { assinantes: number; sobraMedia: number | null; acima: number; usado: number; mensalidades: number }
  planos: { id: string | null; nome: string; assinantes: number; mensalidade: number; usos: number; usado: number; comissao: number; sobra: number }[]
  acima: { assinaturaId: string; clienteId: string | null; nome: string; plano: string; paga: number; usou: number; usos: number }[]
}

export interface Permanencia extends RespostaBase {
  kpis: { permanenciaMeses: number | null; continuam3: number | null; continuam6: number | null; valorPorAssinante: number | null; assinaturas: number }
  coortes: { mes: string; novos: number; continuam: (number | null)[] }[]
}

export interface RelatoriosDeAssinaturas {
  recorrente: Recorrente
  cobrancas: Cobrancas
  rentabilidade: Rentabilidade
  permanencia: Permanencia
}
