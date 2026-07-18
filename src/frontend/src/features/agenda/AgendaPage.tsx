import { useMemo, useState } from 'react'
import { CalendarX2 } from 'lucide-react'
import { EmptyState } from '@/components/shared/EmptyState'
import { Button } from '@/components/ui/button'
import { STATUS_META } from '@/components/shared/StatusPill'
import { useAgendamentos } from './api'
import { useBarbeiros } from '@/features/catalogo/api'
import { useSessionStore, ROLE_INFO } from '@/store/session-store'
import { formatDateLong } from '@/lib/format'
import { gridHeight, heightFromDuration, horasMarcadas, topFromMinutes } from './constants'
import { NewAppointmentDialog } from './NewAppointmentDialog'
import { AppointmentSidePanel } from './AppointmentSidePanel'
import type { Agendamento } from '@/types/domain'

function capitalize(s: string) {
  return s.charAt(0).toUpperCase() + s.slice(1)
}

export function AgendaPage() {
  const perfil = useSessionStore((s) => s.perfil)
  const [dataAtual, setDataAtual] = useState(() => new Date())
  const dataISO = dataAtual.toISOString().slice(0, 10)
  const isHoje = dataISO === new Date().toISOString().slice(0, 10)

  const { data: agendamentos = [] } = useAgendamentos(dataISO)
  const { data: barbeirosTodos = [] } = useBarbeiros()
  const [selecionado, setSelecionado] = useState<Agendamento | null>(null)
  const [novoOpen, setNovoOpen] = useState(false)

  const barbeiros =
    perfil === 'barbeiro' ? barbeirosTodos.filter((b) => b.nome === ROLE_INFO.barbeiro.nome) : barbeirosTodos

  const horas = useMemo(() => horasMarcadas(), [])
  const agora = new Date()
  const nowMin = agora.getHours() * 60 + agora.getMinutes()

  const naoBloqueio = agendamentos.filter((a) => a.status !== 'bloqueio')

  return (
    <div>
      <div className="mb-3.5 flex flex-wrap items-center gap-3.5">
        <div>
          <h1 className="font-display text-2xl text-ink">{perfil === 'barbeiro' ? 'Minha agenda' : 'Agenda'}</h1>
          <div className="mt-0.5 text-[13px] text-muted-foreground">
            {capitalize(formatDateLong(dataAtual))} · {naoBloqueio.length} atendimentos
          </div>
        </div>
        <div className="ml-2 flex items-center gap-1.5">
          <button
            onClick={() => setDataAtual((d) => new Date(d.getTime() - 86400000))}
            className="flex size-7.5 items-center justify-center rounded-md border border-border text-foreground/80 hover:border-gold hover:text-gold"
          >
            ‹
          </button>
          <button
            onClick={() => setDataAtual(new Date())}
            className="rounded-md border border-border px-3 py-1.5 text-[12.5px]"
          >
            Hoje
          </button>
          <button
            onClick={() => setDataAtual((d) => new Date(d.getTime() + 86400000))}
            className="flex size-7.5 items-center justify-center rounded-md border border-border text-foreground/80 hover:border-gold hover:text-gold"
          >
            ›
          </button>
        </div>
        <div className="flex rounded-lg border border-border bg-surface-3 p-0.5">
          <div className="rounded-md bg-gold px-3.5 py-1.5 text-[12.5px] font-semibold text-primary-foreground">Dia</div>
          <div className="cursor-not-allowed px-3.5 py-1.5 text-[12.5px] text-muted-foreground">Semana</div>
        </div>
        <div className="flex-1" />
        <Button onClick={() => setNovoOpen(true)}>+ Novo agendamento</Button>
      </div>

      <div className="mb-3.5 flex flex-wrap gap-3.5">
        {(Object.keys(STATUS_META) as Array<keyof typeof STATUS_META>).map((k) => {
          const meta = STATUS_META[k]
          return (
            <div key={k} className="flex items-center gap-1.5 text-[11.5px] text-muted-foreground">
              <span className={`size-2.5 rounded-sm border-l-2 ${meta.bg} ${meta.borderLeft}`} />
              {meta.label}
            </div>
          )
        })}
      </div>

      {naoBloqueio.length === 0 ? (
        <EmptyState
          icon={CalendarX2}
          title="Nenhum agendamento hoje"
          description="A agenda está livre. Que tal divulgar um horário promocional?"
          action={<Button onClick={() => setNovoOpen(true)}>+ Novo agendamento</Button>}
        />
      ) : (
        <div className="overflow-hidden rounded-2xl border border-border bg-surface-1">
          <div className="flex border-b border-border bg-surface-2">
            <div className="w-14 flex-none" />
            {barbeiros.map((b) => {
              const n = agendamentos.filter((a) => a.barbeiroId === b.id && a.status !== 'bloqueio').length
              return (
                <div key={b.id} className="flex min-w-0 flex-1 items-center gap-2.5 border-l border-border px-3 py-2.5">
                  <div
                    className="flex size-7.5 flex-none items-center justify-center rounded-full border-[1.5px] bg-surface-3 text-[11px] font-bold"
                    style={{ borderColor: b.cor, color: b.cor }}
                  >
                    {b.iniciais}
                  </div>
                  <div className="min-w-0">
                    <div className="truncate text-[13px] font-semibold">{b.nome}</div>
                    <div className="text-[11px] text-muted-2">
                      {n} atendimentos · ★ {b.notaMedia}
                    </div>
                  </div>
                </div>
              )
            })}
          </div>

          <div className="relative flex overflow-hidden" style={{ height: gridHeight() }}>
            <div className="relative w-14 flex-none">
              {horas.map((h) => (
                <div
                  key={h.label}
                  className="absolute right-2 -translate-y-1/2 text-[10.5px] text-faint"
                  style={{ top: h.top }}
                >
                  {h.label}
                </div>
              ))}
            </div>
            {horas.map((h) => (
              <div key={h.label} className="absolute right-0 left-14 h-px bg-[#212121]" style={{ top: h.top }} />
            ))}
            {isHoje && nowMin >= 480 && nowMin <= 1200 && (
              <div className="absolute right-0 left-14 z-5 h-[1.5px] bg-red" style={{ top: topFromMinutes(nowMin) }}>
                <div className="absolute -top-[3.5px] -left-[5px] size-2 rounded-full bg-red" />
              </div>
            )}
            {barbeiros.map((b) => (
              <div key={b.id} className="relative min-w-0 flex-1 border-l border-border">
                {agendamentos
                  .filter((a) => a.barbeiroId === b.id)
                  .map((a) => {
                    const meta = STATUS_META[a.status]
                    const bloqueio = a.status === 'bloqueio'
                    return (
                      <button
                        key={a.id}
                        disabled={bloqueio}
                        onClick={() => setSelecionado(a)}
                        className={`absolute right-1.5 left-1.5 z-2 overflow-hidden rounded-md border-l-[3px] px-2 py-1.5 text-left ${meta.bg} ${meta.borderLeft} ${bloqueio ? 'cursor-default' : 'cursor-pointer hover:brightness-125'}`}
                        style={{ top: topFromMinutes(a.inicioMin), height: heightFromDuration(a.duracaoMin) - 3 }}
                      >
                        <div className="flex items-baseline justify-between gap-1.5">
                          <span className={`text-[10.5px] font-bold ${meta.text}`}>
                            {Math.floor(a.inicioMin / 60)}:{String(a.inicioMin % 60).padStart(2, '0')}
                          </span>
                          <span className={`text-[9.5px] whitespace-nowrap ${meta.text}`}>
                            {a.assinante ? '⭐ Assinante' : a.pago ? '💳 Pago' : ''}
                          </span>
                        </div>
                        {!bloqueio && (
                          <div className="mt-0.5 truncate text-[11.5px] font-semibold text-foreground">
                            {a.clienteNome}
                          </div>
                        )}
                        <div className={`truncate text-[10.5px] ${meta.text}`}>{a.servicoNome}</div>
                      </button>
                    )
                  })}
              </div>
            ))}
          </div>
        </div>
      )}

      <NewAppointmentDialog open={novoOpen} onOpenChange={setNovoOpen} />
      <AppointmentSidePanel agendamento={selecionado} onClose={() => setSelecionado(null)} />
    </div>
  )
}
