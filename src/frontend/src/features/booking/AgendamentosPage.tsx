import { useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { toast } from 'sonner'
import { CalendarDays, Clock, MapPin, Store } from 'lucide-react'
import { format } from 'date-fns'
import { ptBR } from 'date-fns/locale'
import { useAgendamentosDoCliente, useUpdateAgendamento } from '@/features/agenda/api'
import { useBarbeiros } from '@/features/catalogo/api'
import { useBarbearia } from '@/features/configuracoes/api'
import { ConfirmDialog } from '@/components/shared/ConfirmDialog'
import { mapsDirectionsUrl } from '@/components/shared/MapaLocalizacao'
import { enderecoDoMapa } from '@/lib/endereco'
import { cn } from '@/lib/utils'
import { formatMinutesToTime } from '@/lib/format'
import { avisoCancelamento, confirmacaoCancelamento } from '@/lib/politica'
import { useAuthStore } from '@/store/auth-store'
import { useBookingStore } from './store'
import type { Agendamento } from '@/types/domain'

const STATUS: Record<string, { label: string; classes: string }> = {
  agendado: { label: 'Agendado', classes: 'border-border text-foreground/80' },
  aguardando_pagamento: { label: 'Aguardando pagamento', classes: 'border-amber/40 bg-amber/10 text-amber' },
  confirmado: { label: 'Confirmado', classes: 'border-green/40 bg-green/10 text-green-soft' },
  andamento: { label: 'Em atendimento', classes: 'border-blue/40 bg-blue/10 text-blue-soft' },
  concluido: { label: 'Concluído', classes: 'border-green/40 bg-green/10 text-green-soft' },
  noshow: { label: 'Falta', classes: 'border-red/30 bg-red/10 text-red-soft' },
  cancelado: { label: 'Cancelado', classes: 'border-border text-muted-foreground' },
}

function dataLonga(iso: string): string {
  return format(new Date(`${iso}T00:00:00`), "EEE, d 'de' MMM 'de' yyyy", { locale: ptBR })
}

export function AgendamentosPage() {
  const navigate = useNavigate()
  const clienteId = useAuthStore((s) => s.cliente?.id)

  const { data: meus = [] } = useAgendamentosDoCliente(clienteId)
  const { data: barbeiros = [] } = useBarbeiros()
  const { data: barbearia } = useBarbearia()
  const atualizar = useUpdateAgendamento()
  const iniciarReagendamento = useBookingStore((s) => s.iniciarReagendamento)
  const retomarPagamento = useBookingStore((s) => s.retomarPagamento)
  const resetBooking = useBookingStore((s) => s.reset)

  const [aba, setAba] = useState<'proximos' | 'passados'>('proximos')
  const [aCancelar, setACancelar] = useState<Agendamento | null>(null)

  const hojeISO = format(new Date(), 'yyyy-MM-dd')
  const nowMin = new Date().getHours() * 60 + new Date().getMinutes()

  const ativo = (a: Agendamento) =>
    a.status !== 'concluido' &&
    a.status !== 'noshow' &&
    a.status !== 'cancelado' &&
    (a.data > hojeISO || (a.data === hojeISO && a.inicioMin >= nowMin))

  const proximos = meus.filter(ativo).sort((a, b) => a.data.localeCompare(b.data) || a.inicioMin - b.inicioMin)
  const passados = meus.filter((a) => !ativo(a)).sort((a, b) => b.data.localeCompare(a.data) || b.inicioMin - a.inicioMin)
  const lista = aba === 'proximos' ? proximos : passados

  const nomeBarbeiro = (a: Agendamento) =>
    a.barbeiroId === 'any'
      ? 'Qualquer profissional'
      : (barbeiros.find((b) => b.id === a.barbeiroId)?.nome ?? '—')

  function cancelar() {
    if (!aCancelar) return
    const original = aCancelar
    atualizar.mutate({ id: original.id, patch: { status: 'cancelado' } }, {
      onSuccess: (resposta) => toast.success(confirmacaoCancelamento({...original, ...resposta}, barbearia?.regras)),
    })
  }

  function verLocal() {
    const end = enderecoDoMapa(barbearia)
    if (!end) {
      toast.info('Endereço da barbearia ainda não cadastrado.')
      return
    }
    window.open(mapsDirectionsUrl(end, barbearia?.localizacao), '_blank', 'noopener')
  }

  function reagendar(a: Agendamento) {
    iniciarReagendamento({
      id: a.id,
      servicoId: a.servicoId,
      adicionais: a.servicosAdicionais?.map((s) => s.servicoId) ?? [],
      barbeiroId: a.barbeiroId,
      dia: a.data,
      usaPlano: a.formaPagamento === 'plano',
    })
    navigate('/agendar')
  }

  // Reserva com PIX que ainda não foi pago (o cliente fechou ou recarregou a tela).
  const pixPendente = (a: Agendamento) =>
    a.formaPagamento === 'pix' && !a.pago && (a.status === 'aguardando_pagamento' || a.status === 'agendado')

  function pagarAgora(a: Agendamento) {
    retomarPagamento({
      id: a.id,
      servicoId: a.servicoId,
      adicionais: a.servicosAdicionais?.map((s) => s.servicoId) ?? [],
      barbeiroId: a.barbeiroId,
      dia: a.data,
      horario: formatMinutesToTime(a.inicioMin),
    })
    navigate(`/agendar/pix?agendamento=${encodeURIComponent(a.id)}`)
  }

  function novoAgendamento() {
    resetBooking()
    navigate('/agendar')
  }

  function Card({ a }: { a: Agendamento }) {
    const st = STATUS[a.status] ?? STATUS.agendado
    const podeGerenciar = aba === 'proximos'
    return (
      <div className="rounded-2xl border border-border bg-surface-2 p-4">
        <div className="flex items-start gap-3">
          <div className="flex size-11 flex-none items-center justify-center rounded-xl border border-border bg-surface-3 text-muted-foreground">
            <Store className="size-5" strokeWidth={1.7} />
          </div>
          <div className="min-w-0 flex-1">
            <div className="flex items-start justify-between gap-2">
              <div className="truncate text-[14.5px] font-bold text-ink">{barbearia?.nome ?? 'Barbearia'}</div>
              <span className={cn('flex-none rounded-full border px-2 py-0.5 text-[10.5px] font-semibold', st.classes)}>
                {st.label}
              </span>
            </div>
            <div className="mt-0.5 truncate text-[13px] text-foreground/85">{a.servicoNome}</div>
            <div className="truncate text-[12px] text-muted-foreground">{nomeBarbeiro(a)}</div>
          </div>
        </div>

        <div className="mt-3 flex flex-col gap-1.5 text-[12.5px] text-foreground/80">
          <div className="flex items-center gap-2">
            <CalendarDays className="size-4 flex-none text-muted-foreground" strokeWidth={1.7} />
            <span>
              {dataLonga(a.data)} · {formatMinutesToTime(a.inicioMin)}
            </span>
          </div>
          <div className="flex items-center gap-2">
            <Clock className="size-4 flex-none text-muted-foreground" strokeWidth={1.7} />
            <span>{a.duracaoMin} min</span>
          </div>
          <div className="flex items-center gap-2">
            <MapPin className="size-4 flex-none text-muted-foreground" strokeWidth={1.7} />
            <span className="truncate">{barbearia?.endereco || 'Endereço não informado'}</span>
          </div>
        </div>

        {podeGerenciar && pixPendente(a) && (
          <button
            onClick={() => pagarAgora(a)}
            className="mt-3.5 w-full rounded-lg bg-gold py-2.5 text-[13px] font-bold text-primary-foreground hover:bg-gold-hover"
          >
            Pagar agora com PIX
          </button>
        )}

        <div className="mt-3.5 flex gap-2">
          {podeGerenciar && (
            <>
              <button
                onClick={() => reagendar(a)}
                className="flex-1 rounded-lg bg-gold py-2 text-[12.5px] font-bold text-primary-foreground hover:bg-gold-hover"
              >
                Reagendar
              </button>
              <button
                onClick={() => setACancelar(a)}
                className="flex-1 rounded-lg border border-red/30 py-2 text-[12.5px] font-semibold text-red-soft hover:bg-red/8"
              >
                Cancelar
              </button>
            </>
          )}
          <button
            onClick={verLocal}
            className="flex-1 rounded-lg border border-gold/50 bg-gold-soft py-2 text-[12.5px] font-semibold text-gold hover:border-gold hover:bg-gold/15"
          >
            Ver local
          </button>
        </div>
      </div>
    )
  }

  return (
    <div className="px-5 pt-14 pb-6 md:px-6 md:pt-8">
      <div className="mb-4 text-[22px] font-bold text-ink">Agendamentos</div>

      <div className="mb-4 flex border-b border-border">
        {(['proximos', 'passados'] as const).map((k) => (
          <button
            key={k}
            onClick={() => setAba(k)}
            className={cn(
              'flex-1 border-b-2 pb-2.5 text-[13.5px] font-semibold transition-colors',
              aba === k ? 'border-gold text-gold' : 'border-transparent text-muted-foreground hover:text-foreground',
            )}
          >
            {k === 'proximos' ? 'Próximos' : 'Passados'}
          </button>
        ))}
      </div>

      {lista.length === 0 ? (
        <div className="mt-10 flex flex-col items-center gap-3 text-center">
          <CalendarDays className="size-9 text-muted-2" strokeWidth={1.4} />
          <div className="text-sm text-muted-foreground">
            {aba === 'proximos' ? 'Você não tem agendamentos futuros.' : 'Nenhum atendimento no histórico ainda.'}
          </div>
          {aba === 'proximos' && (
            <button
              onClick={novoAgendamento}
              className="mt-1 rounded-lg bg-gold px-4 py-2 text-[12.5px] font-bold text-primary-foreground hover:bg-gold-hover"
            >
              Agendar horário
            </button>
          )}
        </div>
      ) : (
        <div className="flex flex-col gap-3 md:grid md:grid-cols-2 md:items-start">
          {lista.map((a) => (
            <Card key={a.id} a={a} />
          ))}
        </div>
      )}

      <ConfirmDialog
        open={!!aCancelar}
        onOpenChange={(aberto) => {
          if (!aberto) setACancelar(null)
        }}
        title="Cancelar seu agendamento?"
        description={
          aCancelar ? `${aCancelar.servicoNome} — ${dataLonga(aCancelar.data)} às ${formatMinutesToTime(aCancelar.inicioMin)}.` : ''
        }
        confirmLabel="Cancelar"
        cancelLabel="Manter horário"
        onConfirm={cancelar}
      >
        <div className="rounded-lg border border-gold/35 bg-gold-soft p-3 text-[12.5px] leading-relaxed text-ink-gold">
          {aCancelar ? avisoCancelamento(aCancelar, barbearia?.regras) : ''}
        </div>
      </ConfirmDialog>
    </div>
  )
}
