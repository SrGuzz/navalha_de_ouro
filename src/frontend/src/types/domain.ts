export type Perfil = 'dono' | 'gerente' | 'barbeiro' | 'recepcao' | 'cliente'

export type StatusAgendamento =
  'agendado' | 'aguardando_pagamento' | 'confirmado' | 'andamento' | 'concluido' | 'cancelado' | 'noshow' | 'bloqueio'

// 'antecipado' = link de pagamento PIX enviado ao cliente (agendamento pelo painel);
// o backend o trata como pagamento online pendente, igual ao 'pix'.
export type FormaPagamento = 'pix' | 'cartao' | 'dinheiro' | 'local' | 'plano' | 'antecipado'

export interface Usuario {
  id: string
  nome: string
  email: string
  perfil: Perfil
  barbeiroId?: string
  /** false = acesso desativado pelo dono (não entra no painel; o histórico fica). */
  ativo?: boolean
}

/** Índice na lista = dia da semana (0 = domingo), igual ao Date#getDay(). */
export interface HorarioFuncionamento {
  aberto: boolean
  inicioMin: number
  fimMin: number
}

/** Programa de fidelidade da barbearia (cartão de selos). */
export interface FidelidadeConfig {
  ativa: boolean
  /** Selos que completam o cartão. */
  meta: number
}

export interface Barbearia {
  id: string
  nome: string
  cnpj?: string | null
  whatsapp?: string | null
  endereco?: string | null
  horarios: HorarioFuncionamento[]
  fidelidade?: FidelidadeConfig
  /** Serviço, profissional e horário configurados: o site público está no ar. */
  pronto?: boolean
  /** Regras públicas de agendamento e cancelamento (o cliente também vê). */
  regras?: RegrasBarbearia
  /** Tema e cor de destaque do site (padrão: escuro + dourado). */
  aparencia?: {
    tema: 'escuro' | 'claro' | 'automatico'
    corDestaque: string | null
  }
  /** Endereço em partes (null = só o texto livre de antes, ou nenhum). */
  enderecoDetalhado?: import('@/lib/endereco').EnderecoDetalhado | null
  /** Ponto exato marcado no mapa do painel (null = o mapa localiza pelo endereço). */
  localizacao?: import('@/lib/endereco').Coordenadas | null
}

export interface RegrasBarbearia {
  allowNoPreference: boolean
  allowReschedule: boolean
  allowCancellation: boolean
  /** Antecedência mínima para o cliente cancelar (0 = até a hora do atendimento). */
  cancellationLimitHours: number
  /** Até quantos dias à frente o cliente pode marcar (contando a partir de hoje). */
  maxAdvanceDays?: number
  /** Antecedência mínima para marcar no próprio dia. */
  minAdvanceMinutes?: number
  /** Intervalo entre os horários oferecidos. */
  slotMinutes?: number
  /** Depois do prazo: recusado ou permitido retendo o sinal pago. */
  cancelamentoTardio: 'bloquear' | 'reter_sinal'
  /** O envio de WhatsApp está configurado (não garante entrega). */
  whatsappAtivo: boolean
  /** Vende planos de assinatura pelo app (recurso do plano da plataforma). */
  vendePlanos?: boolean
}

export interface Barbeiro {
  id: string
  nome: string
  iniciais: string
  cor: string
  /** Foto enviada ou, sem ela, a da conta Google do profissional. */
  fotoUrl?: string | null
  /** Tem foto enviada (dá para remover). */
  fotoPropria?: boolean
  especialidades: string
  notaMedia: number
  avaliacoes: number
  /** Rótulo legível derivado da escala — gerado pelo backend. */
  horario: string
  /** Dias da semana trabalhados (0 = domingo). */
  diasTrabalho: number[]
  inicioMin: number
  fimMin: number
  /** Intervalo diário (ex.: almoço); null = sem intervalo. */
  intervaloInicioMin?: number | null
  intervaloFimMin?: number | null
  ativo: boolean
}

/** Exceção de agenda: folga, férias, feriado, bloqueio ou ausência. */
export interface ExcecaoAgenda {
  id: string
  /** null = vale para a barbearia inteira. */
  barbeiroId: string | null
  data: string
  diaInteiro: boolean
  inicioMin: number | null
  fimMin: number | null
  tipo: 'folga' | 'ferias' | 'feriado' | 'bloqueio' | 'ausencia'
  motivo: string | null
}

export interface Servico {
  id: string
  nome: string
  duracaoMin: number
  preco: number
  comissaoPct: number
  tipo: 'servico' | 'combo'
  ativo: boolean
  cobrePorAssinatura: boolean
  /** Concluir este serviço credita selo de fidelidade (ausente = sim). */
  contaFidelidade?: boolean
}

export type Combo = Servico & { tipo: 'combo' }

export interface PreferenciasCliente {
  maquina?: string
  estilo?: string
  barba?: string
  barbeiroPreferidoId?: string
}

export interface Cliente {
  id: string
  nome: string
  telefone?: string | null
  /** Posse do telefone confirmada pelo provider ativo (Firebase em HML). */
  telefoneVerificado?: boolean
  email?: string
  /** Só dígitos (11). Necessário para cobrança PIX (Asaas exige CPF do pagador). */
  cpf?: string
  clienteDesde: string
  visitas: number
  faltas: number
  /** Foto enviada ou a da conta Google (só para a equipe e o próprio cliente). */
  fotoUrl?: string | null
  fotoPropria?: boolean
  /** Preferências de atendimento: só chegam para a equipe. As notas internas têm rota própria. */
  preferencias?: PreferenciasCliente
  planoId?: string
  fidelidadeSelos: number
  creditos: number
  /** Se a conta já tem senha definida (contas via Google começam sem). */
  temSenha?: boolean
  /** Bloqueado para agendar online (proteção contra faltas). */
  bloqueado?: boolean
  bloqueadoEm?: string
  bloqueioMotivo?: string
}

/** Estado de estorno confirmado pelo servidor; opcional em respostas antigas. */
export interface DadosEstorno {
  refundStatus?: 'requested' | 'pending' | 'completed' | 'failed' | null
  refundAmount?: string | null
  refundConfirmedAmount?: string
  refundRequestedAt?: string | null
  refundAcceptedAt?: string | null
  refundCompletedAt?: string | null
  refundNeedsVerification?: boolean
}

export interface Agendamento extends DadosEstorno {
  id: string
  clienteId: string
  clienteNome: string
  servicoId: string
  servicoNome: string
  barbeiroId: string
  data: string
  inicioMin: number
  duracaoMin: number
  status: StatusAgendamento
  pago: boolean
  assinante: boolean
  observacoes?: string
  formaPagamento?: FormaPagamento
  /** Outros serviços no mesmo horário (snapshot da reserva). */
  servicosAdicionais?: {
    servicoId: string
    nome: string
    duracaoMin: number
    preco: number
  }[]
}

export interface Avaliacao {
  id: string
  /** Atendimento avaliado — a avaliação é sempre vinculada a um agendamento. */
  agendamentoId: string
  barbeiroId?: string
  estrelas: number
  comentario?: string
}

export interface ProfessionalRule {
  mode: 'any' | 'selected' | 'flexible' | 'separate'
  barberIds: string[]
  groups: Array<{ id: string; barberIds: string[]; limit: number }>
}

export interface ItemPlano {
  servicoId: string
  servicoNome: string
  quantidade: number | 'ilimitado'
  professionalRule?: ProfessionalRule
}

export interface PlanoAssinatura {
  id: string
  nome: string
  precoMensal: number
  ciclo: 'mensal' | 'trimestral' | 'anual'
  servicosIncluidos: ItemPlano[]
  beneficiosExtras?: string
  assinantesAtivos: number
  /** Desativado: sai do site e não aceita novas assinaturas (quem já assina segue). */
  ativo?: boolean
}

export type StatusAssinante = 'ativo' | 'inadimplente' | 'cancelado'

/** Uso do ciclo atual do plano (o ciclo começa no pagamento confirmado). */
export interface UsoCiclo {
  inicio: string
  fim: string
  /** `limite` null = ilimitado. */
  itens: Array<{ servicoNome: string; usados: number; limite: number | null }>
}

export interface Assinante {
  contractedBenefits?: ItemPlano[]
  benefitVersionId?: string | null
  id: string
  clienteId: string
  clienteNome: string
  planoId: string
  planoNome: string
  contractedPrice?: number | null
  billingCycle?: 'mensal' | 'trimestral' | 'anual' | null
  status: StatusAssinante
  /** Resumo textual do uso real no ciclo (ex.: "Corte 2/4 · Barba 0/2"). */
  usoCicloLabel: string
  /** Uso real no ciclo atual, por serviço (null se a assinatura não está ativa). */
  usoCiclo?: UsoCiclo | null
  proximaCobranca: string
  nextDueDate?: string
  paymentMethod?: Pick<CustomerCard, 'id' | 'brand' | 'lastFour'> | null
}

export interface MembershipBenefit {
  /** Extras do mesmo horário consultados: quais o plano cobriria (o servidor decide de novo na reserva). */
  adicionais?: Array<{ servicoId: string; coberto: boolean }>
  professionalRule?: ProfessionalRule | null
  eligibleBarberIds?: string[]
  professionals?: Array<{
    barberId: string
    barberName: string
    eligible: boolean
    canUse: boolean
    groupId: string | null
    limit: number | null
    used: number
    remaining: number | null
    message: string | null
  }>
  selectedBarberId?: string | null
  professionalMessage?: string | null
  isSubscriber: boolean
  subscriptionId: string | null
  subscriptionStatus: StatusAssinante | null
  planId: string | null
  planName: string | null
  serviceCovered: boolean
  canUse: boolean
  unlimited: boolean
  limit: number | null
  used: number
  remaining: number | null
  cycleStartsAt: string | null
  cycleEndsAt: string | null
  message: string | null
  /** 'rede' = plano de outra unidade vinculado a esta conta (saldo global da assinatura de origem). */
  origem?: 'local' | 'rede' | null
  /** Nome da unidade de origem quando `origem === 'rede'`; nunca dados do cliente de lá. */
  redeOrigemNome?: string | null
}

export interface CustomerCard {
  id: string
  brand: string
  lastFour: string
  expiryMonth: number
  expiryYear: number
  holderName: string
  isDefault: boolean
}

export interface CardPayload {
  number: string
  holderName: string
  expiryMonth: number
  expiryYear: number
  ccv: string
  postalCode: string
  addressNumber: string
  addressComplement?: string
}

export interface ComandaItem {
  id: string
  nome: string
  tipo: 'servico' | 'produto'
  /** Quantidade da linha (o total é `valor` × `quantidade`). */
  quantidade: number
  servicoId?: string
  produtoId?: string
  /** Preço UNITÁRIO do item. */
  valor: number
  coberto: boolean
  /** Já pago pelo site na hora de marcar: não entra no total a pagar. */
  pagoOnline?: boolean
  observacao?: string
}

export interface Comanda {
  id: string
  numero: string
  clienteId: string
  clienteNome: string
  barbeiroId: string
  barbeiroNome: string
  /** Agendamento de origem, quando a comanda foi aberta a partir da agenda. */
  agendamentoId?: string
  status: 'aberta' | 'fechada'
  itens: ComandaItem[]
  assinante: boolean
}

export interface Produto {
  id: string
  nome: string
  categoria: 'revenda' | 'insumo'
  quantidade: number
  minimo: number
  custo: number
  venda?: number
}

export interface Notificacao {
  id: string
  tipo: 'agendamento' | 'estoque' | 'assinatura' | 'whatsapp' | 'boas_vindas'
  nivel: 'sucesso' | 'alerta' | 'perigo' | 'info'
  texto: string
  /** ISO 8601, ou null quando o alerta não tem um instante (ex.: estoque baixo). */
  quando: string | null
  /** Rota do painel para onde o clique leva. */
  link: string
}
