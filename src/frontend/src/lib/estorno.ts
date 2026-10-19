import type { DadosEstorno } from '@/types/domain'

interface SituacaoEstorno {
  rotulo: string
  classe: string
  confirmado: boolean
  descricao: string
  emVerificacao?: boolean
}

/** O status da cobrança sozinho não comprova uma devolução histórica. */
export function situacaoEstorno(dados?: DadosEstorno | null, statusOriginal?: string): SituacaoEstorno | null {
  if (!dados) return null
  if (
    (dados.refundNeedsVerification && !(dados.refundStatus === 'pending' && dados.refundAcceptedAt)) ||
    (!dados.refundStatus && (statusOriginal === 'refunded' || statusOriginal === 'estornado'))
  ) {
    return {
      rotulo: 'Estorno em verificação',
      classe: 'bg-gold/10 text-gold',
      confirmado: false,
      emVerificacao: true,
      descricao: 'A devolução ainda precisa ser verificada com o provedor.',
    }
  }
  switch (dados.refundStatus) {
    case 'requested':
      return {
        rotulo: 'Estorno solicitado',
        classe: 'bg-gold/10 text-gold',
        confirmado: false,
        descricao: 'A conclusão depende da confirmação do provedor.',
      }
    case 'pending':
      return {
        rotulo: 'Aguardando confirmação do estorno',
        classe: 'bg-gold/10 text-gold',
        confirmado: false,
        descricao: 'A conclusão depende da confirmação do provedor.',
      }
    case 'completed':
      return {
        rotulo: 'Estorno concluído',
        classe: 'bg-sky-500/10 text-sky-300',
        confirmado: true,
        descricao: 'A devolução foi confirmada pelo provedor.',
      }
    case 'failed':
      return {
        rotulo: 'Estorno falhou',
        classe: 'bg-red/10 text-red-soft',
        confirmado: false,
        descricao: 'Consulte o extrato e fale com a barbearia. Não é necessário pagar novamente.',
      }
    default:
      return null
  }
}
