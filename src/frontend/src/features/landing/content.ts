import type { LucideIcon } from 'lucide-react'
import {
  CalendarDays,
  CreditCard,
  MessageCircle,
  Repeat,
  Users,
} from 'lucide-react'

/**
 * Conteúdo da página institucional da AW Code (domínio raiz). Textos e listas
 * ficam aqui, tipados, para os componentes de layout/animação só desenharem.
 * Nada de métricas ou clientes inventados: os números das telas de exemplo são
 * ilustrativos (e assim sinalizados) e os planos vêm da API.
 */

export const EMPRESA = 'AW Code'
/** Nome comercial do produto para barbearias (decisão comercial em aberto). */
export const PRODUTO = 'Navalha de Ouro'
export const CONTATO_EMAIL = 'contato@navalhacode.com.br'
export const CONTATO_HREF = `mailto:${CONTATO_EMAIL}`

/** Domínio usado nas telas de exemplo (endereço da barbearia fictícia). */
export const DOMINIO_EXEMPLO =
  (import.meta.env.VITE_TENANT_DOMAIN as string | undefined)?.toLowerCase() || 'awcode.com.br'
export const ENDERECO_EXEMPLO = `suabarbearia.${DOMINIO_EXEMPLO}`

export interface NavLink {
  href: `#${string}`
  label: string
}

export const NAV_LINKS: NavLink[] = [
  { href: '#produto', label: 'Produto' },
  { href: '#recursos', label: 'Recursos' },
  { href: '#como-funciona', label: 'Como funciona' },
  { href: '#planos', label: 'Planos' },
  { href: '#contato', label: 'Contato' },
]

export interface Pilar {
  Icon: LucideIcon
  label: string
  detalhe: string
}

export const PILARES: Pilar[] = [
  { Icon: CalendarDays, label: 'Agenda', detalhe: 'online e sem conflito de horário' },
  { Icon: Users, label: 'Clientes', detalhe: 'histórico e preferências de cada um' },
  { Icon: Repeat, label: 'Assinaturas', detalhe: 'planos com cobrança recorrente' },
  { Icon: CreditCard, label: 'Pagamentos', detalhe: 'PIX e cartão com baixa automática' },
  { Icon: MessageCircle, label: 'WhatsApp', detalhe: 'confirmações e lembretes' },
]

export type EtapaHistoriaId = 'antes' | 'agenda' | 'cliente' | 'pagamento' | 'confirmacao'

export interface EtapaHistoria {
  id: EtapaHistoriaId
  tag: string
  titulo: string
  texto: string
}

export const HISTORIA: EtapaHistoria[] = [
  {
    id: 'antes',
    tag: 'Antes',
    titulo: 'A agenda vivia no caderno e no WhatsApp.',
    texto:
      'Horário marcado no meio da conversa, confirmação que ninguém lembra de mandar e PIX conferido no extrato no fim do dia. Funciona até o primeiro sábado lotado.',
  },
  {
    id: 'agenda',
    tag: 'Agenda',
    titulo: 'Cada horário no lugar certo.',
    texto:
      'Os profissionais lado a lado, sem conflito de horário, e os agendamentos online caindo direto na grade do dia.',
  },
  {
    id: 'cliente',
    tag: 'Cliente',
    titulo: 'Você sabe quem vai sentar na cadeira.',
    texto:
      'Histórico de visitas, preferências de corte e plano de cada cliente em uma ficha só, à mão antes do atendimento.',
  },
  {
    id: 'pagamento',
    tag: 'Pagamento',
    titulo: 'O pagamento se confirma sozinho.',
    texto:
      'PIX e cartão com baixa automática. Cobre um sinal na hora de agendar quando fizer sentido, sem conferir comprovante.',
  },
  {
    id: 'confirmacao',
    tag: 'Confirmação',
    titulo: 'E o cliente não esquece o horário.',
    texto:
      'Confirmação e lembrete pelo WhatsApp antes do atendimento. Menos cadeira vazia e nenhuma mensagem digitada à mão.',
  },
]

export type RecursoId =
  | 'agendamento'
  | 'pagamentos'
  | 'equipe'
  | 'planos'
  | 'whatsapp'
  | 'relatorios'
  | 'site'
  | 'admin'

export interface Recurso {
  id: RecursoId
  titulo: string
  texto: string
  /** Classes de grade do card (bento): ocupa mais ou menos colunas. */
  span: string
}

export const RECURSOS: Recurso[] = [
  {
    id: 'agendamento',
    titulo: 'Agendamento online',
    texto:
      'O cliente escolhe serviço, profissional e horário pelo celular, a qualquer hora. O horário entra direto na agenda.',
    span: 'md:col-span-2 lg:col-span-4',
  },
  {
    id: 'pagamentos',
    titulo: 'PIX e cartão',
    texto: 'Cobrança no agendamento ou no balcão, com o pagamento confirmado automaticamente.',
    span: 'md:col-span-1 lg:col-span-2',
  },
  {
    id: 'equipe',
    titulo: 'Gestão da equipe',
    texto: 'Agenda, serviços e comissão de cada profissional, com acesso de acordo com a função.',
    span: 'md:col-span-1 lg:col-span-2',
  },
  {
    id: 'planos',
    titulo: 'Planos e recorrência',
    texto: 'Crie planos de assinatura para seus clientes e receba todo mês com cobrança automática.',
    span: 'md:col-span-1 lg:col-span-2',
  },
  {
    id: 'whatsapp',
    titulo: 'WhatsApp e lembretes',
    texto: 'Confirmações e lembretes saem sozinhos antes de cada horário.',
    span: 'md:col-span-1 lg:col-span-2',
  },
  {
    id: 'relatorios',
    titulo: 'Caixa e relatórios',
    texto: 'Comandas, abertura e fechamento de caixa, faturamento e ocupação em relatórios fáceis de ler.',
    span: 'md:col-span-1 lg:col-span-3',
  },
  {
    id: 'site',
    titulo: 'Site próprio da barbearia',
    texto: 'Cada barbearia ganha seu endereço, com serviços, equipe, planos e agendamento online.',
    span: 'md:col-span-1 lg:col-span-3',
  },
  {
    id: 'admin',
    titulo: 'Administração central',
    texto:
      'Ativação, planos, cobranças e mensagens de cada barbearia acompanhados pela equipe Navalha em um painel central. Você cuida do atendimento.',
    span: 'md:col-span-2 lg:col-span-6',
  },
]

export type EtapaJornadaId = 'encontra' | 'servico' | 'horario' | 'pagamento' | 'lembrete' | 'conta'

export interface EtapaJornada {
  id: EtapaJornadaId
  titulo: string
  texto: string
}

export const JORNADA: EtapaJornada[] = [
  {
    id: 'encontra',
    titulo: 'Encontra a barbearia',
    texto: 'Pelo link no Instagram ou no WhatsApp, o cliente chega ao site da barbearia.',
  },
  {
    id: 'servico',
    titulo: 'Escolhe serviço e profissional',
    texto: 'Preço e duração de cada serviço à vista, e o profissional de preferência.',
  },
  {
    id: 'horario',
    titulo: 'Seleciona o horário',
    texto: 'Só aparecem horários realmente livres na agenda daquele profissional.',
  },
  {
    id: 'pagamento',
    titulo: 'Paga ou confirma',
    texto: 'PIX, cartão ou pagamento na barbearia, conforme a regra que você definir.',
  },
  {
    id: 'lembrete',
    titulo: 'Recebe o lembrete',
    texto: 'Uma mensagem no WhatsApp antes do horário, com os detalhes do atendimento.',
  },
  {
    id: 'conta',
    titulo: 'Gerencia pela própria conta',
    texto: 'Reagenda, cancela e acompanha a assinatura sem precisar ligar para a barbearia.',
  },
]

export type ModuloGestorId =
  | 'agenda'
  | 'ocupacao'
  | 'faturamento'
  | 'clientes'
  | 'assinaturas'
  | 'equipe'
  | 'relatorios'

export interface ModuloGestor {
  id: ModuloGestorId
  label: string
  texto: string
}

export const MODULOS_GESTOR: ModuloGestor[] = [
  { id: 'agenda', label: 'Agenda do dia', texto: 'Quem atende quem, a que horas e o que falta confirmar.' },
  { id: 'ocupacao', label: 'Ocupação', texto: 'Quanto da agenda está preenchida, hora a hora.' },
  { id: 'faturamento', label: 'Faturamento', texto: 'O que entrou hoje, no caixa e nos pagamentos online.' },
  { id: 'clientes', label: 'Clientes', texto: 'Quem é novo, quem voltou e quem não aparece há um tempo.' },
  { id: 'assinaturas', label: 'Assinaturas', texto: 'Assinantes ativos e a receita recorrente do mês.' },
  { id: 'equipe', label: 'Equipe', texto: 'Atendimentos e comissão de cada profissional.' },
  { id: 'relatorios', label: 'Relatórios', texto: 'Faturamento, comissões e ocupação prontos para exportar.' },
]

export interface PassoComoFunciona {
  numero: string
  titulo: string
  texto: string
}

export const COMO_FUNCIONA: PassoComoFunciona[] = [
  {
    numero: '01',
    titulo: 'Cadastre sua barbearia',
    texto: 'Nome, endereço da sua página e plano. O cadastro é online e leva poucos passos.',
  },
  {
    numero: '02',
    titulo: 'Configure equipe, serviços e horários',
    texto: 'Profissionais, serviços com preço e duração e o horário de funcionamento da casa.',
  },
  {
    numero: '03',
    titulo: 'Comece a receber agendamentos',
    texto: 'Compartilhe o link da sua página e acompanhe cada horário pelo painel.',
  },
]

/** O que a plataforma faz sozinha depois do cadastro (provisionamento automático). */
export const AUTOMACAO_ATIVACAO: string[] = [
  'Endereço próprio da barbearia criado',
  'Conexão segura (HTTPS) ativada',
  'Painel liberado e aviso por e-mail',
]

/** Rótulos dos recursos de plano (SaasPlan.features) exibidos na seção de planos. */
/** "Até 500 clientes" / "Clientes ilimitados" — null quando o plano não informa. */
export function limiteClientes(max: number | null | undefined): string | null {
  if (max === undefined) return null
  if (max === null) return 'Clientes ilimitados'
  return max === 1 ? '1 cliente' : `Até ${max.toLocaleString('pt-BR')} clientes`
}

/** "Até 2.000 mensagens de WhatsApp/mês" — null quando o plano não inclui envios. */
export function franquiaWhatsapp(max: number | null | undefined): string | null {
  if (max === undefined || max === 0) return null
  if (max === null) return 'Mensagens de WhatsApp ilimitadas'
  return `Até ${max.toLocaleString('pt-BR')} mensagens de WhatsApp/mês`
}

export const RECURSOS_DO_PLANO: Record<string, string> = {
  agenda: 'Agenda e agendamento online',
  clientes: 'Cadastro e histórico de clientes',
  online_payments: 'Pagamentos online (PIX e cartão)',
  custom_whatsapp: 'WhatsApp com número próprio',
  advanced_reports: 'Relatórios avançados',
  custom_branding: 'Cores e tema do site da barbearia',
  multiple_locations: 'Mais de uma unidade',
  api_access: 'Acesso à API',
}
