import type { StatusAgendamento } from '@/types/domain'
import { cn } from '@/lib/utils'

export const STATUS_META: Record<
  StatusAgendamento,
  { label: string; bg: string; border: string; borderLeft: string; text: string }
> = {
  agendado: {
    label: 'Agendado',
    bg: 'bg-status-agendado-bg',
    border: 'border-status-agendado-border',
    borderLeft: 'border-l-status-agendado-border',
    text: 'text-status-agendado-text',
  },
  aguardando_pagamento: {
    label: 'Aguardando pagamento',
    bg: 'bg-status-aguardando-bg',
    border: 'border-status-aguardando-border',
    borderLeft: 'border-l-status-aguardando-border',
    text: 'text-status-aguardando-text',
  },
  confirmado: {
    label: 'Confirmado',
    bg: 'bg-status-confirmado-bg',
    border: 'border-status-confirmado-border',
    borderLeft: 'border-l-status-confirmado-border',
    text: 'text-status-confirmado-text',
  },
  andamento: {
    label: 'Em andamento',
    bg: 'bg-status-andamento-bg',
    border: 'border-status-andamento-border',
    borderLeft: 'border-l-status-andamento-border',
    text: 'text-status-andamento-text',
  },
  concluido: {
    label: 'Concluído',
    bg: 'bg-status-concluido-bg',
    border: 'border-status-concluido-border',
    borderLeft: 'border-l-status-concluido-border',
    text: 'text-status-concluido-text',
  },
  cancelado: {
    label: 'Cancelado',
    bg: 'bg-status-cancelado-bg',
    border: 'border-status-cancelado-border',
    borderLeft: 'border-l-status-cancelado-border',
    text: 'text-status-cancelado-text',
  },
  noshow: {
    label: 'No-show',
    bg: 'bg-status-noshow-bg',
    border: 'border-status-noshow-border',
    borderLeft: 'border-l-status-noshow-border',
    text: 'text-status-noshow-text',
  },
  bloqueio: {
    label: 'Bloqueio',
    bg: 'bg-status-bloqueio-bg',
    border: 'border-status-bloqueio-border',
    borderLeft: 'border-l-status-bloqueio-border',
    text: 'text-status-bloqueio-text',
  },
}

/**
 * Bloqueio não é atendimento e cancelado não chegou a acontecer — nenhum dos
 * dois entra nas contagens de "N atendimentos". Espelha o DashboardController.
 */
export function contaComoAtendimento(status: StatusAgendamento): boolean {
  return status !== 'bloqueio' && status !== 'cancelado'
}

/**
 * Cancelado e no-show devolvem a vaga para a agenda — mesma regra do
 * assertSemConflito no backend.
 */
export function ocupaHorario(status: StatusAgendamento): boolean {
  return status !== 'cancelado' && status !== 'noshow'
}

export function StatusPill({ status, className }: { status: StatusAgendamento; className?: string }) {
  const meta = STATUS_META[status] ?? STATUS_META.agendado
  return (
    <span
      className={cn(
        'inline-flex items-center rounded-full px-2.5 py-1 text-[11px] font-semibold',
        meta.bg,
        meta.text,
        className,
      )}
    >
      {meta.label}
    </span>
  )
}
