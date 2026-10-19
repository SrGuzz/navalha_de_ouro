import type { Agendamento, DadosEstorno, RegrasBarbearia } from '@/types/domain'
import { situacaoEstorno } from './estorno'

/**
 * Textos de cancelamento montados a partir das regras reais da barbearia
 * (prazo, retenção do sinal) e da forma de pagamento do horário — antes eram
 * fixos ("+2h", "crédito integral") e contradiziam a configuração.
 */

const PADRAO: RegrasBarbearia = {
  allowNoPreference: false,
  allowReschedule: true,
  allowCancellation: true,
  cancellationLimitHours: 0,
  cancelamentoTardio: 'bloquear',
  whatsappAtivo: false,
}

type Horario = Pick<Agendamento, 'data' | 'inicioMin' | 'pago' | 'formaPagamento'> & DadosEstorno

function pagoOnline(a: Horario): boolean {
  return a.pago && (a.formaPagamento === 'pix' || a.formaPagamento === 'cartao' || a.formaPagamento === 'antecipado')
}

/** Faltam menos horas que o prazo de cancelamento? */
export function cancelamentoTardio(a: Horario, regras?: RegrasBarbearia, agora = new Date()): boolean {
  const r = regras ?? PADRAO
  if (r.cancellationLimitHours <= 0) return false
  const [ano, mes, dia] = a.data.split('-').map(Number)
  const inicio = new Date(ano, mes - 1, dia, Math.floor(a.inicioMin / 60), a.inicioMin % 60)
  return inicio.getTime() - agora.getTime() < r.cancellationLimitHours * 3_600_000
}

/** Resumo da regra, para o rodapé do agendamento. */
export function resumoCancelamento(regras?: RegrasBarbearia): string {
  const r = regras ?? PADRAO
  if (!r.allowCancellation) return 'Para cancelar, fale com a barbearia.'
  if (r.cancellationLimitHours <= 0) return 'Se precisar, cancele pelo app até a hora do atendimento.'
  return r.cancelamentoTardio === 'reter_sinal'
    ? `Cancele pelo app até ${r.cancellationLimitHours}h antes; depois disso, o valor pago não é devolvido.`
    : `Cancele pelo app até ${r.cancellationLimitHours}h antes; depois disso, só a barbearia cancela.`
}

/** O que acontece se o cliente cancelar este horário agora. */
export function avisoCancelamento(a: Horario, regras?: RegrasBarbearia, agora = new Date()): string {
  const r = regras ?? PADRAO
  if (!r.allowCancellation) return 'O cancelamento online está desativado. Fale com a barbearia.'
  if (cancelamentoTardio(a, r, agora)) {
    if (r.cancelamentoTardio === 'bloquear') {
      return `Faltam menos de ${r.cancellationLimitHours}h: o cancelamento online não é mais possível. Fale com a barbearia.`
    }
    return a.pago
      ? `Faltam menos de ${r.cancellationLimitHours}h: se cancelar, o valor pago não é devolvido.`
      : `Faltam menos de ${r.cancellationLimitHours}h, mas você ainda pode cancelar.`
  }
  if (pagoOnline(a)) return 'O estorno será solicitado no mesmo meio de pagamento (PIX ou cartão). A conclusão depende da confirmação do provedor.'
  if (a.pago) return 'O valor pago volta como crédito na sua conta.'
  return 'Nada foi cobrado: o horário só será liberado.'
}

/** Mensagem depois de cancelar. */
export function confirmacaoCancelamento(a: Horario, regras?: RegrasBarbearia, agora = new Date()): string {
  const estorno = situacaoEstorno(a)
  if (estorno) return `Agendamento cancelado. ${estorno.rotulo}. ${estorno.descricao}`
  const r = regras ?? PADRAO
  if (a.pago && cancelamentoTardio(a, r, agora) && r.cancelamentoTardio === 'reter_sinal') {
    return 'Agendamento cancelado. O valor pago fica com a barbearia (cancelamento fora do prazo).'
  }
  if (pagoOnline(a)) return 'Agendamento cancelado. O estorno foi solicitado. A conclusão depende da confirmação do provedor.'
  if (a.pago) return 'Agendamento cancelado. O valor voltou como crédito na sua conta.'
  return 'Agendamento cancelado.'
}
