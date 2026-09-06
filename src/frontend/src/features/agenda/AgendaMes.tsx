import { format, isSameMonth, isToday } from 'date-fns'
import { STATUS_META, contaComoAtendimento } from '@/components/shared/StatusPill'
import type { Agendamento } from '@/types/domain'

const SEMANA = ['Seg', 'Ter', 'Qua', 'Qui', 'Sex', 'Sáb', 'Dom']

/**
 * Visão mensal: grade de calendário (semanas × dias). Cada célula mostra os
 * primeiros agendamentos do dia (com "+N mais") e um total. Clicar num
 * agendamento abre o painel lateral; clicar na célula abre aquele dia na
 * visão diária.
 */
export function AgendaMes({
  dias,
  dataAtual,
  agendamentos,
  onSelecionarDia,
  onSelecionarAgendamento,
}: {
  dias: Date[]
  dataAtual: Date
  agendamentos: Agendamento[]
  onSelecionarDia: (d: Date) => void
  onSelecionarAgendamento: (a: Agendamento) => void
}) {
  const porData = new Map<string, Agendamento[]>()
  for (const a of agendamentos) {
    const arr = porData.get(a.data)
    if (arr) arr.push(a)
    else porData.set(a.data, [a])
  }
  for (const arr of porData.values()) arr.sort((x, y) => x.inicioMin - y.inicioMin)

  return (
    <div className="overflow-hidden rounded-2xl border border-border bg-surface-1">
      <div className="grid grid-cols-7 border-b border-border bg-surface-2">
        {SEMANA.map((w) => (
          <div key={w} className="px-2 py-2 text-center text-[11px] tracking-wide text-muted-2 uppercase">
            {w}
          </div>
        ))}
      </div>
      <div className="grid grid-cols-7 [&>*:nth-child(7n+1)]:border-l-0">
        {dias.map((d) => {
          const iso = format(d, 'yyyy-MM-dd')
          const doMes = isSameMonth(d, dataAtual)
          const ehHoje = isToday(d)
          const lista = (porData.get(iso) ?? []).filter((a) => a.status !== 'bloqueio')
          const amostra = lista.slice(0, 3)
          // O contador do canto conta atendimentos; cancelados aparecem na
          // célula, mas não inflam o número do dia.
          const total = lista.filter((a) => contaComoAtendimento(a.status)).length
          return (
            <div
              key={iso}
              onClick={() => onSelecionarDia(d)}
              className={`flex min-h-[112px] cursor-pointer flex-col border-b border-l border-border p-1.5 transition-colors hover:bg-surface-2 ${
                doMes ? '' : 'bg-surface-2/40'
              }`}
            >
              <div className="mb-1 flex items-center justify-between">
                <span
                  className={`flex size-6 items-center justify-center rounded-full text-[12px] ${
                    ehHoje ? 'bg-gold font-bold text-primary-foreground' : doMes ? 'text-ink' : 'text-faint'
                  }`}
                >
                  {format(d, 'd')}
                </span>
                {total > 0 && <span className="text-[10px] text-muted-2">{total}</span>}
              </div>
              <div className="flex flex-col gap-0.5">
                {amostra.map((a) => {
                  const meta = STATUS_META[a.status] ?? STATUS_META.agendado
                  const cancelado = a.status === 'cancelado'
                  return (
                    <button
                      key={a.id}
                      onClick={(e) => {
                        e.stopPropagation()
                        onSelecionarAgendamento(a)
                      }}
                      className={`truncate rounded border-l-2 px-1 py-0.5 text-left text-[10px] hover:brightness-125 ${meta.bg} ${meta.borderLeft} ${meta.text} ${cancelado ? 'line-through opacity-70' : ''}`}
                    >
                      {Math.floor(a.inicioMin / 60)}:{String(a.inicioMin % 60).padStart(2, '0')} {a.clienteNome}
                    </button>
                  )
                })}
                {lista.length > 3 && <span className="px-1 text-[10px] text-muted-2">+{lista.length - 3} mais</span>}
              </div>
            </div>
          )
        })}
      </div>
    </div>
  )
}
