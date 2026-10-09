import type { Servico } from '@/types/domain'

/** Serviços adicionais por horário (o backend aplica o mesmo limite). */
export const MAX_ADICIONAIS = 3

export interface SelecaoServicos {
  servico?: Servico
  extras: Servico[]
  /** Ids dos adicionais que ainda existem no catálogo, na ordem escolhida. */
  adicionaisIds: string[]
  /** "Corte + Barba". */
  nome: string
  duracaoMin: number
  preco: number
}

/**
 * Serviço principal + adicionais do mesmo horário, com nome, duração e valor
 * somados — só para exibir: o backend recalcula tudo a partir do catálogo.
 */
export function montarSelecao(servicos: Servico[], servicoId?: string, adicionais: string[] = []): SelecaoServicos {
  const servico = servicos.find((s) => s.id === servicoId)
  const extras = adicionais
    .filter((id) => id !== servicoId)
    .map((id) => servicos.find((s) => s.id === id))
    .filter((s): s is Servico => !!s)
  const todos = servico ? [servico, ...extras] : []

  return {
    servico,
    extras,
    adicionaisIds: extras.map((s) => s.id),
    nome: todos.map((s) => s.nome).join(' + '),
    duracaoMin: todos.reduce((t, s) => t + (s.duracaoMin ?? 0), 0),
    preco: todos.reduce((t, s) => t + Number(s.preco ?? 0), 0),
  }
}
