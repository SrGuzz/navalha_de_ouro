import type { RespostaBase } from '../api'

export type OcupacaoId = 'taxa' | 'mapa' | 'proximos' | 'antecedencia' | 'perdas'

export interface Profissional {
  id: string
  nome: string
}

/** Minutos disponíveis e vendidos. */
export interface Uso {
  disponivel: number
  vendido: number
  pct: number | null
}

export interface Taxa extends RespostaBase {
  kpis: { pct: number | null; pctAnterior: number | null; disponivel: number; vendido: number; receitaPorHora: number | null }
  porProfissional: (Profissional & Uso)[]
  semanas: ({ de: string; ate: string } & Uso)[]
}

export interface Mapa extends RespostaBase {
  profissionais: Profissional[]
  celulas: { barbeiroId: string; semana: number; hora: number; disponivel: number; vendido: number }[]
  /** Pedidos na lista de espera do período, por dia da semana (0 = domingo). */
  esperaPorSemana: Record<string, number>
}

export interface Proximos extends RespostaBase {
  /** Tamanho do horário livre contado (o serviço mais pedido), em minutos. */
  duracao: number
  valorMedio: number | null
  profissionais: Profissional[]
  dias: { dia: string; livres: number; porProfissional: { id: string; livres: number }[]; espera: number }[]
  hoje: { inicioMin: number; barbeiroId: string; nome: string }[]
  hojeTotal: number
}

export type FaixaAntecedencia = 'mesmo_dia' | '1' | '2_3' | '4_7' | '8_mais'

export interface Antecedencia extends RespostaBase {
  total: number
  medianaDias: number | null
  faixas: Record<FaixaAntecedencia, number>
  /** % da agenda de cada dia da semana já vendida 7, 3 e 1 dia antes, e no fim. */
  enchimento: { semana: number; antes7: number | null; antes3: number | null; vespera: number | null; final: number | null }[]
}

export interface Perdas extends RespostaBase {
  kpis: {
    minutos: number
    pctDaEscala: number | null
    valorEstimado: number | null
    valorFaltas: number
    faltas: number
    faltasMin: number
    tardios: number
    tardiosMin: number
    folgaMin: number
    bloqueioMin: number
    prazoHoras: number
  }
  porProfissional: (Profissional & { faltas: number; faltasMin: number; tardios: number; tardiosMin: number; folgaDias: number; folgaMin: number; bloqueioMin: number })[]
}

export interface RelatoriosDeOcupacao {
  taxa: Taxa
  mapa: Mapa
  proximos: Proximos
  antecedencia: Antecedencia
  perdas: Perdas
}
