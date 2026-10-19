import { useState } from 'react'
import { useBarbearia } from '@/features/configuracoes/api'
import { fidelidadeDa } from '@/lib/fidelidade'
import { useNavigate } from 'react-router-dom'
import { toast } from 'sonner'
import { Sheet, SheetContent, SheetHeader, SheetTitle } from '@/components/ui/sheet'
import { Button } from '@/components/ui/button'
import { StatusPill } from '@/components/shared/StatusPill'
import { ConfirmDialog } from '@/components/shared/ConfirmDialog'
import { useCliente } from '@/features/clientes/api'
import { useBarbeiros, useServicos } from '@/features/catalogo/api'
import { formatMinutesToTime, initials } from '@/lib/format'
import { format, parseISO } from 'date-fns'
import { ptBR } from 'date-fns/locale'
import { situacaoPagamento } from '@/lib/pagamento'
import { avisoCancelamento, confirmacaoCancelamento } from '@/lib/politica'
import { useAppointmentRescheduleHistory, useUpdateAgendamento } from './api'
import { RescheduleAppointmentDialog } from './RescheduleAppointmentDialog'
import type { Agendamento } from '@/types/domain'

export function AppointmentSidePanel({
  agendamento,
  onClose,
}: {
  agendamento: Agendamento | null
  onClose: () => void
}) {
  const [confirmCancel, setConfirmCancel] = useState(false)
  const [confirmFinalizar, setConfirmFinalizar] = useState(false)
  const [remarcando, setRemarcando] = useState<Agendamento | null>(null)
  const navigate = useNavigate()
  const { data: cliente } = useCliente(agendamento?.clienteId)
  const { data: barbeiros = [] } = useBarbeiros()
  const { data: servicos = [] } = useServicos()
  const { data: barbearia } = useBarbearia()
  const configFidelidade = fidelidadeDa(barbearia)
  // Selo só com o programa ligado e se o serviço conta selo.
  const creditaSelo =
    configFidelidade.ativa && (servicos.find((s) => s.id === agendamento?.servicoId)?.contaFidelidade ?? true)
  const atualizar = useUpdateAgendamento()
  const { data: historicoReagendamentos = [] } = useAppointmentRescheduleHistory(agendamento?.id)

  const barbeiro = barbeiros.find((b) => b.id === agendamento?.barbeiroId)

  // A ação principal do painel acompanha o estágio do atendimento:
  // agendado/confirmado → iniciar; andamento → finalizar; encerrado → nada a fazer.
  const podeIniciar = agendamento?.status === 'agendado' || agendamento?.status === 'confirmado'
  const emAndamento = agendamento?.status === 'andamento'
  const concluido = agendamento?.status === 'concluido'
  const cancelado = agendamento?.status === 'cancelado'

  function iniciar() {
    if (!agendamento) return
    atualizar.mutate(
      { id: agendamento.id, patch: { status: 'andamento' } },
      {
        onSuccess: () => {
          toast.success(`Atendimento iniciado — comanda aberta para ${agendamento.clienteNome}`)
          onClose()
        },
      },
    )
  }

  function finalizar() {
    if (!agendamento) return
    atualizar.mutate(
      { id: agendamento.id, patch: { status: 'concluido' } },
      {
        onSuccess: () => {
          toast.success(`Atendimento de ${agendamento.clienteNome} finalizado — comanda liberada para pagamento`)
          onClose()
        },
      },
    )
  }

  function irParaComanda() {
    onClose()
    navigate('/admin/caixa')
  }

  function reagendar() {
    if (!agendamento) return
    setRemarcando(agendamento)
    onClose()
  }

  // Cancelar não apaga: o agendamento fica no histórico marcado como cancelado
  // (e o horário volta a ficar disponível para reserva).
  function cancelar() {
    if (!agendamento) return
    atualizar.mutate(
      { id: agendamento.id, patch: { status: 'cancelado' } },
      {
        onSuccess: (resposta) => {
          toast.success(confirmacaoCancelamento({...agendamento, ...resposta}, barbearia?.regras))
          onClose()
        },
      },
    )
  }

  return (
    <>
      <Sheet open={!!agendamento} onOpenChange={(v) => !v && onClose()}>
        <SheetContent className="w-[380px] gap-0 border-l border-border bg-surface-2 p-5.5 sm:max-w-[380px]">
          {agendamento && (
            <>
              <SheetHeader className="mb-1 p-0">
                <SheetTitle className="sr-only">Detalhes do agendamento</SheetTitle>
                <StatusPill status={agendamento.status} className="w-fit" />
              </SheetHeader>

              <div className="mt-3 mb-4 flex items-center gap-3">
                <div className="flex size-11.5 flex-none items-center justify-center rounded-full border border-line-strong bg-surface-3 font-bold text-gold">
                  {initials(agendamento.clienteNome || '?')}
                </div>
                <div>
                  <div className="text-base font-semibold">{agendamento.clienteNome}</div>
                  <div className="text-xs text-muted-foreground">{cliente?.telefone ?? '—'}</div>
                </div>
              </div>

              <div className="flex flex-col gap-2.5 rounded-lg border border-border bg-surface-3 p-3.5 text-[13px]">
                <div className="flex justify-between">
                  <span className="text-muted-foreground">Serviço</span>
                  <span>{agendamento.servicoNome}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-muted-foreground">Horário</span>
                  <span>
                    {agendamento.data === format(new Date(), 'yyyy-MM-dd')
                      ? 'Hoje'
                      : format(parseISO(agendamento.data), "EEE, dd/MM", { locale: ptBR })}
                    , {formatMinutesToTime(agendamento.inicioMin)} · {agendamento.duracaoMin} min
                  </span>
                </div>
                <div className="flex justify-between">
                  <span className="text-muted-foreground">Barbeiro</span>
                  <span>{barbeiro?.nome ?? '—'}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-muted-foreground">Pagamento</span>
                  <span className={agendamento.assinante ? 'text-gold' : agendamento.pago ? 'text-green-soft' : ''}>
                    {situacaoPagamento(agendamento)}
                  </span>
                </div>
              </div>

              <div className="mt-3 flex gap-2.5">
                <div className="flex-1 rounded-lg border border-border bg-surface-3 p-3 text-center">
                  <div className={`text-lg font-bold ${(cliente?.faltas ?? 0) >= 2 ? 'text-red-soft' : ''}`}>
                    {cliente?.faltas ?? 0}
                  </div>
                  <div className="text-[11px] text-muted-foreground">faltas no histórico</div>
                </div>
                <div className="flex-1 rounded-lg border border-border bg-surface-3 p-3 text-center">
                  <div className="text-lg font-bold">{cliente?.visitas ?? 0}</div>
                  <div className="text-[11px] text-muted-foreground">visitas</div>
                </div>
              </div>

              <div className="mt-3.5">
                <div className="mb-1.5 text-[11.5px] font-semibold tracking-wide text-muted-foreground uppercase">
                  Observações do barbeiro
                </div>
                <div className="rounded-lg border border-border bg-surface-3 p-3 text-[13px] leading-relaxed text-foreground/85">
                  {agendamento.observacoes || 'Sem observações registradas.'}
                </div>
              </div>

              {historicoReagendamentos.length > 0 && (
                <div className="mt-3.5">
                  <div className="mb-1.5 text-[11.5px] font-semibold tracking-wide text-muted-foreground uppercase">
                    Histórico de reagendamentos
                  </div>
                  <div className="flex max-h-36 flex-col gap-2 overflow-y-auto rounded-lg border border-border bg-surface-3 p-3">
                    {historicoReagendamentos.map((item) => (
                      <div key={item.id} className="border-b border-border pb-2 text-[11.5px] last:border-0 last:pb-0">
                        <div className="text-foreground/90">
                          {item.from.data} às {formatMinutesToTime(item.from.inicioMin)} → {item.to.data} às{' '}
                          {formatMinutesToTime(item.to.inicioMin)}
                        </div>
                        <div className="mt-0.5 text-muted-foreground">
                          {item.actorType === 'cliente' ? 'Cliente' : (item.actorName ?? 'Equipe')}
                          {item.createdAt ? ` · ${new Date(item.createdAt).toLocaleString('pt-BR')}` : ''}
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {agendamento.status !== 'bloqueio' && (
                <div className="mt-5 flex flex-col gap-2.5">
                  {podeIniciar && (
                    <Button onClick={iniciar} disabled={atualizar.isPending} className="h-10.5">
                      ▶ Iniciar atendimento
                    </Button>
                  )}

                  {emAndamento && (
                    <>
                      <Button
                        onClick={() => setConfirmFinalizar(true)}
                        disabled={atualizar.isPending}
                        className="h-10.5"
                      >
                        ✓ Finalizar atendimento
                      </Button>
                      <Button variant="outline" className="h-9.5" onClick={irParaComanda}>
                        Abrir comanda no caixa
                      </Button>
                    </>
                  )}

                  {concluido && (
                    <div className="rounded-lg border border-border bg-surface-3 p-3 text-center text-[12.5px] text-muted-foreground">
                      Atendimento concluído — visita registrada no histórico do cliente.
                    </div>
                  )}

                  {cancelado && (
                    <>
                      <div className="rounded-lg border border-border bg-surface-3 p-3 text-center text-[12.5px] text-muted-foreground">
                        Agendamento cancelado — mantido no histórico. O horário voltou a ficar livre na agenda.
                      </div>
                      <Button variant="outline" className="h-9.5" onClick={reagendar}>
                        Reagendar
                      </Button>
                    </>
                  )}

                  {!emAndamento && !concluido && !cancelado && (
                    <div className="flex gap-2.5">
                      <Button variant="outline" className="h-9.5 flex-1" onClick={reagendar}>
                        Reagendar
                      </Button>
                      <Button
                        variant="outline"
                        className="h-9.5 flex-1 border-red/30 text-red-soft hover:border-red hover:bg-red/10"
                        disabled={atualizar.isPending}
                        onClick={() => setConfirmCancel(true)}
                      >
                        Cancelar
                      </Button>
                    </div>
                  )}
                </div>
              )}
            </>
          )}
        </SheetContent>
      </Sheet>

      {remarcando && <RescheduleAppointmentDialog key={remarcando.id} agendamento={remarcando} onClose={() => setRemarcando(null)} />}

      <ConfirmDialog
        open={confirmFinalizar}
        onOpenChange={setConfirmFinalizar}
        destructive={false}
        title="Finalizar este atendimento?"
        description={`${agendamento?.clienteNome ?? ''} — ${agendamento?.servicoNome ?? ''}. A comanda fica liberada para pagamento no caixa.`}
        confirmLabel="Finalizar atendimento"
        onConfirm={finalizar}
      >
        <div className="rounded-lg border border-border bg-surface-3 p-3 text-[12.5px] leading-relaxed text-muted-foreground">
          Ao finalizar, a visita é contabilizada no histórico do cliente
          {creditaSelo ? ' e um selo de fidelidade é creditado.' : '.'}
        </div>
      </ConfirmDialog>

      <ConfirmDialog
        open={confirmCancel}
        onOpenChange={setConfirmCancel}
        title="Cancelar este agendamento?"
        description={`${agendamento?.clienteNome ?? ''} — ${agendamento?.servicoNome ?? ''}, hoje às ${
          agendamento ? formatMinutesToTime(agendamento.inicioMin) : ''
        }. O cliente será notificado por WhatsApp.`}
        confirmLabel="Cancelar agendamento"
        onConfirm={cancelar}
      >
        <div className="rounded-lg border border-gold/35 bg-gold-soft p-3 text-[12.5px] leading-relaxed text-ink-gold">
          {agendamento ? avisoCancelamento(agendamento, barbearia?.regras) : ''}{' '}
          O agendamento continua visível na agenda marcado como cancelado, e o horário volta a ficar livre.
        </div>
      </ConfirmDialog>
    </>
  )
}
