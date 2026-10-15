import type { AvailableMethod, BillingType, Invoice, InvoiceEvent, InvoiceStatus, RestrictionReason, SubscriptionStatus } from './api'

export const FORMA_LABEL: Record<BillingType, string> = {
  PIX: 'PIX',
  BOLETO: 'Boleto',
  CREDIT_CARD: 'Cartão de crédito',
}

/** Forma de pagamento; UNDEFINED = qualquer forma; null = não informada (nada é inventado). */
export function rotuloForma(forma: AvailableMethod | null | undefined, vazio = 'Não informada'): string {
  if (!forma) return vazio
  return forma === 'UNDEFINED' ? 'Qualquer forma' : FORMA_LABEL[forma as BillingType] ?? forma
}

export function rotuloCartao(card: { brand: string | null; last4: string } | null | undefined): string | null {
  return card ? `${card.brand ?? 'Cartão'} •••• ${card.last4}` : null
}

/** Uma linha do histórico da fatura, em linguagem simples. */
export function descreverEvento(e: InvoiceEvent): string {
  const de = rotuloForma(e.fromMethod)
  const para = rotuloForma(e.toMethod)
  const cartao = rotuloCartao(e.card)
  const quem = e.actor === 'platform_admin' ? ' pela plataforma' : ''
  switch (e.type) {
    case 'invoice_issued': return `Fatura emitida${e.toMethod ? ` (${para})` : ''}`
    case 'method_changed': return `Forma de pagamento alterada${quem}: ${de} → ${para}`
    case 'method_change_failed': return `Não foi possível mudar para ${para}; ${de} continuou valendo`
    case 'method_change_uncertain': return `Mudança para ${para} sem resposta do provedor; conferida na próxima ação`
    case 'method_restored': return `Forma anterior restaurada: ${para}`
    case 'method_restore_failed': return `Não foi possível restaurar ${para}; escolha a forma de novo`
    case 'card_attempt': return `Tentativa de pagamento no cartão${cartao ? ` ${cartao}` : ''}`
    case 'card_verifying': return `Pagamento no cartão em verificação${cartao ? ` (${cartao})` : ''}`
    case 'card_refused': return `Cartão recusado${cartao ? ` (${cartao})` : ''}`
    case 'card_not_charged': return 'Tentativa no cartão encerrada sem cobrança'
    case 'payment_confirmed': return `Pagamento confirmado pelo provedor${e.toMethod ? ` via ${rotuloForma(e.toMethod)}` : ''}${cartao ? ` (${cartao})` : ''}`
    case 'invoice_overdue': return 'Fatura vencida'
    case 'invoice_cancelled': return 'Fatura cancelada'
    case 'invoice_refunded': return 'Pagamento estornado'
    case 'amount_adjusted':
    case 'due_date_adjusted':
    case 'extra_creation_uncertain':
    case 'extra_creation_failed':
      return e.message ?? e.type
    default: return e.message ?? e.type
  }
}

export const STATUS_FATURA: Record<InvoiceStatus, { label: string; classe: string }> = {
  pending: { label: 'Em aberto', classe: 'bg-gold/10 text-gold' },
  paid: { label: 'Paga', classe: 'bg-green/10 text-green' },
  expired: { label: 'Vencida', classe: 'bg-red/10 text-red-soft' },
  cancelled: { label: 'Cancelada', classe: 'bg-highlight-soft text-muted-foreground' },
  refunded: { label: 'Estornada', classe: 'bg-highlight-soft text-muted-foreground' },
}

/** Estado exibido: cobrança no cartão com resultado incerto aparece "Em verificação". */
export function statusExibido(f: Pick<Invoice, 'status' | 'cardCharge'>): { label: string; classe: string } {
  if ((f.status === 'pending' || f.status === 'expired') && (f.cardCharge === 'verifying' || f.cardCharge === 'processing')) {
    return { label: 'Em verificação', classe: 'bg-sky-500/10 text-sky-300' }
  }
  return STATUS_FATURA[f.status] ?? STATUS_FATURA.pending
}

export const STATUS_ASSINATURA: Record<SubscriptionStatus, { label: string; classe: string }> = {
  trialing: { label: 'Período de teste', classe: 'bg-sky-500/10 text-sky-300' },
  active: { label: 'Ativa', classe: 'bg-green/10 text-green' },
  past_due: { label: 'Em atraso', classe: 'bg-gold/10 text-gold' },
  suspended: { label: 'Suspensa', classe: 'bg-red/10 text-red-soft' },
  canceled: { label: 'Cancelada', classe: 'bg-highlight-soft text-muted-foreground' },
  expired: { label: 'Expirada', classe: 'bg-highlight-soft text-muted-foreground' },
  incomplete: { label: 'Incompleta', classe: 'bg-gold/10 text-gold' },
}

export function aberta(f: Pick<Invoice, 'status'>): boolean {
  return f.status === 'pending' || f.status === 'expired'
}

export function formatarData(iso: string | null | undefined): string {
  if (!iso) return '—'
  // Datas puras (AAAA-MM-DD) são do calendário, sem fuso: não convertem para UTC.
  const d = /^\d{4}-\d{2}-\d{2}$/.test(iso) ? new Date(`${iso}T12:00:00`) : new Date(iso)
  return Number.isNaN(d.getTime()) ? '—' : d.toLocaleDateString('pt-BR')
}

export function formatarValor(valor: string | number | null | undefined): string {
  const n = Number(valor ?? 0)
  return n.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' })
}

/** Texto da restrição para o dono (o que aconteceu e o que fazer). */
/** Filial paga pela matriz: a pendência é da matriz, não desta unidade. */
export function mensagemRestricaoDaRede(reason: RestrictionReason, matrizNome?: string | null): { titulo: string; texto: string; grave: boolean } {
  const matriz = matrizNome ? `matriz ${matrizNome}` : 'matriz da rede'
  if (reason === 'suspended_admin') return mensagemRestricao(reason)
  if (reason === 'past_due_grace' || reason === 'canceled_until_period_end') {
    return { titulo: 'Mensalidade da rede pendente', texto: `Esta unidade é paga pela ${matriz}. Avise o responsável para evitar a restrição do painel.`, grave: false }
  }
  return { titulo: 'Painel restrito', texto: `A mensalidade da rede, paga pela ${matriz}, está pendente. Avise o responsável pela matriz.`, grave: true }
}

export function mensagemRestricao(reason: RestrictionReason, graceEndsAt?: string | null, periodEnd?: string | null): { titulo: string; texto: string; grave: boolean } {
  switch (reason) {
    case 'past_due_grace':
      return {
        titulo: 'Mensalidade em atraso',
        texto: graceEndsAt
          ? `Regularize até ${formatarData(graceEndsAt)} para evitar a restrição do painel.`
          : 'Regularize para evitar a restrição do painel.',
        grave: false,
      }
    case 'canceled_until_period_end':
      return {
        titulo: 'Assinatura cancelada',
        texto: periodEnd ? `O acesso continua até ${formatarData(periodEnd)}.` : 'O acesso continua até o fim do período pago.',
        grave: false,
      }
    case 'past_due':
      return { titulo: 'Painel restrito', texto: 'A tolerância da mensalidade em atraso terminou. Pague a fatura em aberto para liberar o acesso.', grave: true }
    case 'suspended_financial':
      return { titulo: 'Painel suspenso por falta de pagamento', texto: 'Pague as faturas vencidas para liberar o acesso. A liberação acontece assim que o pagamento for confirmado.', grave: true }
    case 'suspended_admin':
      return { titulo: 'Conta suspensa pela plataforma', texto: 'Esta suspensão é administrativa: o pagamento não reativa o acesso sozinho. Fale com o suporte da plataforma.', grave: true }
    case 'canceled':
      return { titulo: 'Assinatura encerrada', texto: 'O período pago terminou. Fale com a equipe da plataforma para contratar novamente.', grave: true }
    case 'expired':
      return { titulo: 'Assinatura expirada', texto: 'Fale com a equipe da plataforma para reativar.', grave: true }
    case 'incomplete':
      return { titulo: 'Contratação incompleta', texto: 'Conclua a forma de pagamento para liberar o acesso.', grave: true }
  }
}
