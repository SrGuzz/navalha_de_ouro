import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { apiGet, apiPost } from '@/lib/http'

/** Abas de Relatórios › Clientes (mesma ordem e ids do backend). */
export type RelatorioClientesId =
  | 'panorama'
  | 'retencao'
  | 'chame'
  | 'valor'
  | 'segmentos'
  | 'preferencias'
  | 'faltas'
  | 'assinantes'
  | 'fidelidade'
  | 'satisfacao'
  | 'espera'
  | 'cadastro'

interface Base {
  periodo: { de: string; ate: string }
  /** Data das situações: o fim do período, ou hoje se ele não acabou. */
  referencia: string
}

export interface Panorama extends Base {
  kpis: {
    ativos90: number
    ativos90Anterior: number
    novos: number
    novosAnterior: number
    retorno60: number | null
    frequenciaDias: number | null
    gastoMedio: number | null
    atendidos: number
  }
  meses: { mes: string; novos: number; recorrentes: number; reativados: number }[]
  carteira: {
    total: number
    ativos: number
    emRisco: number
    inativos: number
    perdidos: number
    gastoMensalAtivos: number | null
    gastoMensalEmRisco: number | null
  }
}

export interface Retencao extends Base {
  kpis: { retorno30: number | null; retorno60: number | null; retorno90: number | null; diasAteSegunda: number | null }
  coortes: { mes: string; novos: number; retorno: (number | null)[] }[]
  frequencia: { faixa: string; clientes: number }[]
  porProfissional: { nome: string; novos: number; voltaram: number; pct: number | null }[]
}

export type GrupoChame = 'atrasados' | 'em_risco' | 'sumiram' | 'assinantes'

export interface ClienteParaChamar {
  id: string
  nome: string
  telefone: string | null
  grupo: GrupoChame
  assinante: boolean
  plano: string | null
  costumeDias: number
  costumeProprio: boolean
  semVirDias: number
  ultimaVisita: string
  servico: string | null
  profissional: string | null
  gastoMensal: number
  chamadoEm: string | null
}

export interface ChameDeVolta extends Base {
  kpis: { paraChamar: number; gastoParado: number; voltaramAposContato: number | null; chamados30: number }
  contagem: { atrasados: number; em_risco: number; sumiram: number; assinantes: number; chamados: number }
  chamadoRecenteDias: number
  clientes: ClienteParaChamar[]
}

export interface MelhoresClientes extends Base {
  kpis: {
    ticketMedio: number | null
    gastoMedio12m: number | null
    concentracaoTop20: number | null
    vipQtd: number
    vipCorte: number | null
    clientesComGasto: number
  }
  /** Participação acumulada no faturamento a cada 10% dos clientes (0% a 100%). */
  curva: number[]
  faixas: { faixa: string; clientes: number }[]
  ranking: { id: string; nome: string; visitas: number; gasto: number; ticket: number; ultimaVisita: string | null; plano: string | null }[]
}

export type SegmentoId = 'campeoes' | 'fieis' | 'novos' | 'ocasionais' | 'atencao' | 'em_risco' | 'hibernando'

export interface Segmentos extends Base {
  total: number
  inicioEm: string
  segmentos: {
    id: SegmentoId
    nome: string
    clientes: number
    inicio: number
    pctBase: number | null
    pctReceita: number | null
    lista: { id: string; nome: string; telefone: string | null; semVirDias: number; visitas12: number; gasto12: number }[]
  }[]
}

export interface Preferencias extends Base {
  kpis: {
    atendimentos: number
    fidelidadeProfissional: number | null
    antecedenciaDias: number | null
    mesmoDia: number | null
    comAdicional: number | null
  }
  /** dias[0..6] (domingo a sábado) × faixas de horário. */
  calor: { faixas: string[]; dias: number[][] }
  servicos: { nome: string; atendimentos: number; novos: number }[]
  profissionais: { nome: string; clientesAtivos: number; fieis: number | null; novos: number; retorno60: number | null }[]
}

export interface Faltas extends Base {
  kpis: {
    faltas: number
    faltasAnterior: number
    taxa: number | null
    cancelamentos: number
    cancelTardios: number
    sinaisRetidos: number
    valorPerdido: number
    remarcacoes: number
    remarcacoesPct: number | null
    bloqueados: number
    prazoHoras: number
  }
  porDia: number[]
  meses: { mes: string; taxa: number | null; agendamentos: number }[]
  sinal: { grupo: string; agendamentos: number; taxa: number | null }[]
  clientes: {
    id: string
    nome: string
    telefone: string | null
    faltas: number
    cancelTardios: number
    remarcacoes: number
    ultima: { tipo: 'faltas' | 'cancelTardios' | 'remarcacoes'; data: string } | null
    situacao: 'bloqueado' | 'sinal' | 'normal'
  }[]
}

export interface Assinantes extends Base {
  kpis: {
    ativos: number
    novos: number
    cancelados: number
    usoMedio: number | null
    semUsar: number
    atrasadas: number
    valorAtrasado: number
    permanenciaMeses: number | null
  }
  faixasUso: { faixa: string; assinantes: number }[]
  planos: { nome: string; ativos: number; usoMedio: number | null; cancelados: number }[]
  atencao: {
    assinaturaId: string
    clienteId: string
    nome: string
    telefone: string | null
    plano: string
    usados: number | null
    limite: number | null
    semVirDias: number | null
    situacao: 'cobranca_atrasada' | 'nao_usa' | 'pouco_uso'
  }[]
}

export interface Fidelidade extends Base {
  ativa: boolean
  meta: number
  kpis: { selosNoPeriodo: number; cartoesCompletos: number; perto: number; comCartao: number; creditosTotal: number; creditosClientes: number }
  completos: CartaoFidelidade[]
  perto: CartaoFidelidade[]
  creditos: { id: string; nome: string; telefone: string | null; creditos: number; semVirDias: number | null }[]
}

export interface CartaoFidelidade {
  id: string
  nome: string
  telefone: string | null
  selos: number
  faltam: number
  semVirDias: number | null
}

export interface AvaliacaoDoRelatorio {
  id: string
  clienteId: string | null
  cliente: string
  telefone: string | null
  profissional: string | null
  estrelas: number
  comentario: string | null
  data: string | null
}

export interface Satisfacao extends Base {
  kpis: { media: number | null; mediaGeral: number | null; totalGeral: number; avaliacoes: number; pctAvaliados: number | null; baixas: number }
  distribuicao: { estrelas: number; avaliacoes: number }[]
  profissionais: { nome: string; media: number; avaliacoes: number }[]
  comentarios: AvaliacaoDoRelatorio[]
  baixas: AvaliacaoDoRelatorio[]
}

export interface ListaDeEspera extends Base {
  kpis: { pedidos: number; atendidos: number; pctAtendidos: number | null; avisados: number; semHorario: number }
  porDia: number[]
  porPeriodo: { nome: string; pedidos: number }[]
  porProfissional: { nome: string; pedidos: number }[]
  pendentes: {
    id: string
    clienteId: string | null
    cliente: string
    telefone: string | null
    data: string
    periodo: string
    servico: string | null
    profissional: string | null
    status: string
  }[]
}

export interface Cadastro extends Base {
  kpis: {
    total: number
    telefoneVerificado: number | null
    comTelefone: number | null
    comEmail: number | null
    comCpf: number | null
    incompletos: number
    duplicados: number
  }
  incompletos: { id: string; nome: string; falta: string[]; desde: string | null; visitas: number }[]
  duplicados: { motivo: 'nome' | 'telefone'; clientes: { id: string; nome: string; telefone: string | null; visitas: number }[] }[]
}

export interface RelatoriosDeClientes {
  panorama: Panorama
  retencao: Retencao
  chame: ChameDeVolta
  valor: MelhoresClientes
  segmentos: Segmentos
  preferencias: Preferencias
  faltas: Faltas
  assinantes: Assinantes
  fidelidade: Fidelidade
  satisfacao: Satisfacao
  espera: ListaDeEspera
  cadastro: Cadastro
}

/** Uma aba de Relatórios › Clientes no período (só busca a aba aberta). */
export function useRelatorioClientes<K extends RelatorioClientesId>(id: K, de: string, ate: string, enabled = true) {
  return useQuery({
    queryKey: ['relatorios-clientes', id, de, ate],
    queryFn: () => apiGet<RelatoriosDeClientes[K]>(`/api/relatorios/clientes/${id}?de=${de}&ate=${ate}`),
    enabled: enabled && !!de && !!ate,
    staleTime: 60_000,
  })
}

/** "Já chamei": registra o contato e atualiza a lista "Chame de volta". */
export function useRegistrarContato() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (dados: { clienteId: string; canal?: 'whatsapp' | 'telefone' | 'outro' }) =>
      apiPost<{ clienteId: string; chamadoEm: string }>('/api/relatorios/clientes/contatos', dados),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['relatorios-clientes', 'chame'] }),
  })
}
