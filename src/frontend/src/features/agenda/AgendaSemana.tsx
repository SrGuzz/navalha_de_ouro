import { format, isSameDay } from 'date-fns'
import { ptBR } from 'date-fns/locale'
import { STATUS_META, contaComoAtendimento } from '@/components/shared/StatusPill'
import { distribuirEmFaixas, gridHeight, heightFromDuration, horasMarcadas, topFromMinutes } from './constants'
import type { Agendamento } from '@/types/domain'

function capitalize(s: string) {
  return s.charAt(0).toUpperCase() + s.slice(1)
}

/**
 * Grade semanal: 7 colunas (dias) × eixo de horas, mostrando os agendamentos
 * de um único barbeiro. Reutiliza as mesmas constantes de layout da visão Dia
 * (topFromMinutes/heightFromDuration/gridHeight), então os blocos ficam
 * alinhados ao mesmo eixo temporal. Agendamentos cancelados continuam na grade
 * mas liberam o horário, então cada dia passa por distribuirEmFaixas para que
 * o cancelado e quem tomou o lugar dele apareçam lado a lado.
 */
export function AgendaSemana({
  dias,
  agendamentosPorDia,
  onSelect,
}: {
  dias: Date[]
  agendamentosPorDia: Agendamento[][]
  onSelect: (a: Agendamento) => void
}) {
  const horas = horasMarcadas()
  const agora = new Date()
  const nowMin = agora.getHours() * 60 + agora.getMinutes()

  return (
    // No celular os 7 dias não espremem: a grade rola na horizontal.
    <div className="overflow-x-auto overflow-y-hidden rounded-2xl border border-border bg-surface-1">
      <div className="min-w-[686px]">
      <div className="flex border-b border-border bg-surface-2">
        <div className="sticky left-0 z-[6] w-14 flex-none bg-surface-2" />
        {dias.map((d, i) => {
          const ehHoje = isSameDay(d, agora)
          const n = agendamentosPorDia[i].filter((a) => contaComoAtendimento(a.status)).length
          return (
            <div
              key={i}
              className={`min-w-0 flex-1 border-l border-border px-2 py-2 text-center ${ehHoje ? 'bg-gold-soft' : ''}`}
            >
              <div className="text-[10.5px] tracking-wide text-muted-2 uppercase">
                {capitalize(format(d, 'EEEEEE', { locale: ptBR }))}
              </div>
              <div className={`text-[15px] leading-tight font-semibold ${ehHoje ? 'text-ink-gold' : 'text-ink'}`}>
                {format(d, 'd')}
              </div>
              <div className="text-[10px] text-muted-2">{n} atend.</div>
            </div>
          )
        })}
      </div>

      <div className="relative flex overflow-clip" style={{ height: gridHeight() }}>
        <div className="sticky left-0 z-[6] w-14 flex-none bg-surface-1">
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
          <div key={h.label} className="absolute right-0 left-14 h-px bg-border/60" style={{ top: h.top }} />
        ))}
        {dias.map((d, i) => {
          const ehHoje = isSameDay(d, agora)
          return (
            <div key={i} className="relative min-w-0 flex-1 border-l border-border">
              {ehHoje && nowMin >= 480 && nowMin <= 1200 && (
                <div className="absolute right-0 left-0 z-5 h-[1.5px] bg-red" style={{ top: topFromMinutes(nowMin) }}>
                  <div className="absolute -top-[3.5px] -left-[3px] size-2 rounded-full bg-red" />
                </div>
              )}
              {distribuirEmFaixas(agendamentosPorDia[i]).map(({ item: a, faixa, faixas }) => {
                const meta = STATUS_META[a.status] ?? STATUS_META.agendado
                const bloqueio = a.status === 'bloqueio'
                const cancelado = a.status === 'cancelado'
                return (
                  <button
                    key={a.id}
                    disabled={bloqueio}
                    onClick={() => onSelect(a)}
                    className={`absolute z-2 overflow-hidden rounded border-l-[3px] px-1 py-0.5 text-left ${meta.bg} ${meta.borderLeft} ${bloqueio ? 'cursor-default' : 'cursor-pointer hover:brightness-125'} ${cancelado ? 'border-dashed opacity-70' : ''}`}
                    style={{
                      top: topFromMinutes(a.inicioMin),
                      height: heightFromDuration(a.duracaoMin) - 2,
                      left: `calc(${(faixa / faixas) * 100}% + 2px)`,
                      width: `calc(${100 / faixas}% - 4px)`,
                    }}
                  >
                    <div className={`text-[9.5px] font-bold ${meta.text}`}>
                      {Math.floor(a.inicioMin / 60)}:{String(a.inicioMin % 60).padStart(2, '0')}
                    </div>
                    {!bloqueio && (
                      <div
                        className={`truncate text-[10px] font-semibold ${cancelado ? 'text-muted-foreground line-through' : 'text-foreground'}`}
                      >
                        {a.clienteNome}
                      </div>
                    )}
                    <div className={`truncate text-[9.5px] ${meta.text} ${cancelado ? 'line-through' : ''}`}>
                      {a.servicoNome}
                    </div>
                  </button>
                )
              })}
            </div>
          )
        })}
      </div>
      </div>
    </div>
  )
}
