import { useEffect, useMemo, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import {
  addDays,
  addMonths,
  eachDayOfInterval,
  endOfMonth,
  endOfWeek,
  format,
  isSameDay,
  isValid,
  parseISO,
  startOfMonth,
  startOfWeek,
} from 'date-fns'
import { ptBR } from 'date-fns/locale'
import { CalendarX2 } from 'lucide-react'
import { EmptyState } from '@/components/shared/EmptyState'
import { Button } from '@/components/ui/button'
import { STATUS_META, contaComoAtendimento } from '@/components/shared/StatusPill'
import { useAgendamentos, useAgendamentosIntervalo, useAgendamentosSemana } from './api'
import { useBarbeiros } from '@/features/catalogo/api'
import { useSessionStore } from '@/store/session-store'
import { useAuthStore } from '@/store/auth-store'
import { formatDateLong, formatNota } from '@/lib/format'
import { distribuirEmFaixas, gridHeight, heightFromDuration, horasMarcadas, topFromMinutes } from './constants'
import { NewAppointmentDialog } from './NewAppointmentDialog'
import { AppointmentSidePanel } from './AppointmentSidePanel'
import { AgendaSemana } from './AgendaSemana'
import { AgendaMes } from './AgendaMes'
import { ListaEsperaSheet } from '@/features/lista-espera/ListaEsperaSheet'
import { useListaEspera } from '@/features/lista-espera/api'
import { useExcecoesAgenda } from '@/features/equipe/folgas-api'
import { formatarMinutos } from '@/lib/expediente'
import type { Agendamento } from '@/types/domain'
import { ConteudoDoAvatar } from '@/components/shared/FotoAvatar'

type Modo = 'dia' | 'semana' | 'mes'

const ROTULO_EXCECAO: Record<string, string> = {
  folga: 'Folga',
  ferias: 'Férias',
  feriado: 'Feriado',
  bloqueio: 'Bloqueio',
  ausencia: 'Ausência',
}

function capitalize(s: string) {
  return s.charAt(0).toUpperCase() + s.slice(1)
}

/** Largura da coluna de horários e mínima de cada profissional (px). */
const LARGURA_HORAS = 56
const LARGURA_MIN_COLUNA = 150

export function AgendaPage() {
  const perfil = useSessionStore((s) => s.perfil)
  const [modo, setModo] = useState<Modo>('dia')
  const [dataAtual, setDataAtual] = useState(() => new Date())
  const [semanaBarbeiroId, setSemanaBarbeiroId] = useState<string | null>(null)
  const dataISO = format(dataAtual, 'yyyy-MM-dd')
  const isHoje = isSameDay(dataAtual, new Date())

  const { data: agendamentos = [] } = useAgendamentos(dataISO)
  const { data: barbeirosTodos = [] } = useBarbeiros()
  const [selecionado, setSelecionado] = useState<Agendamento | null>(null)

  // Vindo da busca (?data=AAAA-MM-DD&agendamento=id): abre o dia e o atendimento.
  const [params, setParams] = useSearchParams()
  const dataDoLink = params.get('data')
  const agendamentoDoLink = params.get('agendamento')
  useEffect(() => {
    const dia = dataDoLink ? parseISO(dataDoLink) : null
    if (!dia || !isValid(dia)) return
    setModo('dia')
    setDataAtual(dia)
  }, [dataDoLink])
  useEffect(() => {
    const alvo = agendamentoDoLink ? agendamentos.find((a) => a.id === agendamentoDoLink) : undefined
    if (!alvo) return
    setSelecionado(alvo)
    setParams(
      (atual) => {
        atual.delete('data')
        atual.delete('agendamento')
        return atual
      },
      { replace: true },
    )
  }, [agendamentoDoLink, agendamentos, setParams])
  const [novoOpen, setNovoOpen] = useState(false)
  const [esperaOpen, setEsperaOpen] = useState(false)
  const { data: listaEspera = [] } = useListaEspera(dataISO)
  const naEspera = Array.isArray(listaEspera) ? listaEspera.length : 0
  // Folgas, férias e bloqueios do dia: explicam por que um horário não aparece livre.
  const { data: excecoesDoDia = [] } = useExcecoesAgenda(dataISO, dataISO)

  // "Minha agenda": o profissional vinculado ao login do barbeiro.
  const meuBarbeiroId = useAuthStore((s) => s.admin?.barbeiroId)
  const barbeiros = perfil === 'barbeiro' ? barbeirosTodos.filter((b) => b.id === meuBarbeiroId) : barbeirosTodos

  // Semana (segunda a domingo) que contém a data atual.
  const diasSemana = useMemo(() => {
    const inicio = startOfWeek(dataAtual, { weekStartsOn: 1 })
    return Array.from({ length: 7 }, (_, i) => addDays(inicio, i))
  }, [dataAtual])
  const diasSemanaISO = useMemo(() => diasSemana.map((d) => format(d, 'yyyy-MM-dd')), [diasSemana])

  const semanaResults = useAgendamentosSemana(diasSemanaISO, modo === 'semana')

  const barbeiroSemana = barbeiros.find((b) => b.id === semanaBarbeiroId) ?? barbeiros[0]
  const agendamentosPorDia = diasSemana.map((_, i) =>
    (semanaResults[i]?.data ?? []).filter((a) => a.barbeiroId === barbeiroSemana?.id),
  )
  const totalSemana = agendamentosPorDia.reduce(
    (acc, arr) => acc + arr.filter((a) => contaComoAtendimento(a.status)).length,
    0,
  )

  // Mês: grade que cobre o mês inteiro em semanas completas (segunda a domingo).
  const diasMes = useMemo(() => {
    const inicio = startOfWeek(startOfMonth(dataAtual), { weekStartsOn: 1 })
    const fim = endOfWeek(endOfMonth(dataAtual), { weekStartsOn: 1 })
    return eachDayOfInterval({ start: inicio, end: fim })
  }, [dataAtual])
  const mesQuery = useAgendamentosIntervalo(
    format(diasMes[0], 'yyyy-MM-dd'),
    format(diasMes[diasMes.length - 1], 'yyyy-MM-dd'),
    modo === 'mes',
  )
  const idsBarbeiros = new Set(barbeiros.map((b) => b.id))
  const agendamentosMes = (mesQuery.data ?? []).filter((a) => idsBarbeiros.has(a.barbeiroId))
  const totalMes = agendamentosMes.filter(
    (a) => contaComoAtendimento(a.status) && a.data.slice(0, 7) === format(dataAtual, 'yyyy-MM'),
  ).length

  const horas = useMemo(() => horasMarcadas(), [])
  const agora = new Date()
  const nowMin = agora.getHours() * 60 + agora.getMinutes()

  const atendimentos = agendamentos.filter((a) => contaComoAtendimento(a.status))

  function navegar(dir: 1 | -1) {
    setDataAtual((d) => (modo === 'mes' ? addMonths(d, dir) : addDays(d, dir * (modo === 'semana' ? 7 : 1))))
  }

  return (
    <div>
      <div className="mb-3.5 flex flex-wrap items-center gap-3.5">
        {/* Largura fixa: o texto da data/contagem varia de tamanho, mas o bloco
            não — assim as setas e o botão "Hoje" ficam ancorados no lugar.
            Dimensionado para o maior rótulo (ex.: "Segunda-feira, 30 de
            novembro · 24 atendimentos"); truncate é a rede de segurança. */}
        <div className="w-80 shrink-0">
          <h1 className="font-display text-2xl text-ink">{perfil === 'barbeiro' ? 'Minha agenda' : 'Agenda'}</h1>
          <div className="mt-0.5 truncate text-[13px] text-muted-foreground">
            {modo === 'dia'
              ? `${capitalize(formatDateLong(dataAtual))} · ${atendimentos.length} atendimentos`
              : modo === 'semana'
                ? `${format(diasSemana[0], 'd MMM', { locale: ptBR })} – ${format(diasSemana[6], 'd MMM', {
                    locale: ptBR,
                  })} · ${totalSemana} atendimentos`
                : `${capitalize(format(dataAtual, "MMMM 'de' yyyy", { locale: ptBR }))} · ${totalMes} atendimentos`}
          </div>
        </div>
        <div className="ml-2 flex items-center gap-1.5">
          <button
            onClick={() => navegar(-1)}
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
            onClick={() => navegar(1)}
            className="flex size-7.5 items-center justify-center rounded-md border border-border text-foreground/80 hover:border-gold hover:text-gold"
          >
            ›
          </button>
        </div>
        <div className="flex rounded-lg border border-border bg-surface-3 p-0.5">
          <button
            onClick={() => setModo('dia')}
            className={`rounded-md px-3.5 py-1.5 text-[12.5px] ${
              modo === 'dia' ? 'bg-gold font-semibold text-primary-foreground' : 'text-muted-foreground hover:text-foreground'
            }`}
          >
            Dia
          </button>
          <button
            onClick={() => setModo('semana')}
            className={`rounded-md px-3.5 py-1.5 text-[12.5px] ${
              modo === 'semana'
                ? 'bg-gold font-semibold text-primary-foreground'
                : 'text-muted-foreground hover:text-foreground'
            }`}
          >
            Semana
          </button>
          <button
            onClick={() => setModo('mes')}
            className={`rounded-md px-3.5 py-1.5 text-[12.5px] ${
              modo === 'mes' ? 'bg-gold font-semibold text-primary-foreground' : 'text-muted-foreground hover:text-foreground'
            }`}
          >
            Mês
          </button>
        </div>
        <div className="flex-1" />
        <Button variant="outline" onClick={() => setEsperaOpen(true)}>
          Lista de espera{naEspera > 0 ? ` (${naEspera})` : ''}
        </Button>
        <Button onClick={() => setNovoOpen(true)}>+ Novo agendamento</Button>
      </div>

      {modo === 'dia' && Array.isArray(excecoesDoDia) && excecoesDoDia.length > 0 && (
        <div role="note" aria-label="Folgas e bloqueios do dia" className="mb-3.5 flex flex-wrap gap-2">
          {excecoesDoDia.map((e) => {
            const quem = e.barbeiroId ? (barbeirosTodos.find((b) => b.id === e.barbeiroId)?.nome ?? 'Profissional') : 'Barbearia inteira'
            const quando = e.diaInteiro || e.inicioMin == null || e.fimMin == null ? 'dia inteiro' : `${formatarMinutos(e.inicioMin)}–${formatarMinutos(e.fimMin)}`
            return (
              <span key={e.id} className="rounded-full border border-red/30 bg-red/8 px-3 py-1 text-[12px] text-foreground/85">
                <b className="font-semibold">{ROTULO_EXCECAO[e.tipo] ?? 'Bloqueio'}</b> · {quem} · {quando}
                {e.motivo ? ` · ${e.motivo}` : ''}
              </span>
            )
          })}
        </div>
      )}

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

      {modo === 'mes' ? (
        <AgendaMes
          dias={diasMes}
          dataAtual={dataAtual}
          agendamentos={agendamentosMes}
          onSelecionarDia={(d) => {
            setDataAtual(d)
            setModo('dia')
          }}
          onSelecionarAgendamento={setSelecionado}
        />
      ) : modo === 'semana' ? (
        <>
          {barbeiros.length > 1 && (
            <div className="mb-3.5 flex flex-wrap items-center gap-2">
              <span className="text-[12px] text-muted-foreground">Barbeiro:</span>
              {barbeiros.map((b) => {
                const ativo = b.id === barbeiroSemana?.id
                return (
                  <button
                    key={b.id}
                    onClick={() => setSemanaBarbeiroId(b.id)}
                    className={`flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-[12px] ${
                      ativo ? 'border-gold bg-gold-soft text-ink-gold' : 'border-border text-muted-foreground hover:text-foreground'
                    }`}
                  >
                    <span
                      className="flex size-5 items-center justify-center rounded-full border-[1.5px] text-[9px] font-bold"
                      style={{ borderColor: b.cor, color: b.cor }}
                    >
                      <ConteudoDoAvatar fotoUrl={b.fotoUrl}>{b.iniciais}</ConteudoDoAvatar>
                    </span>
                    {b.nome}
                  </button>
                )
              })}
            </div>
          )}
          <AgendaSemana dias={diasSemana} agendamentosPorDia={agendamentosPorDia} onSelect={setSelecionado} />
        </>
      ) : atendimentos.length === 0 ? (
        <EmptyState
          icon={CalendarX2}
          title="Nenhum agendamento hoje"
          description="A agenda está livre. Que tal divulgar um horário promocional?"
          action={<Button onClick={() => setNovoOpen(true)}>+ Novo agendamento</Button>}
        />
      ) : (
        // No celular as colunas dos barbeiros não espremem: a grade rola na
        // horizontal (coluna de horários fixa à esquerda).
        <div className="overflow-x-auto overflow-y-hidden rounded-2xl border border-border bg-surface-1">
          <div style={{ minWidth: LARGURA_HORAS + barbeiros.length * LARGURA_MIN_COLUNA }}>
          <div className="flex border-b border-border bg-surface-2">
            <div className="sticky left-0 z-[6] w-14 flex-none bg-surface-2" />
            {barbeiros.map((b) => {
              const n = agendamentos.filter((a) => a.barbeiroId === b.id && contaComoAtendimento(a.status)).length
              return (
                <div key={b.id} className="flex min-w-0 flex-1 items-center gap-2.5 border-l border-border px-3 py-2.5">
                  <div
                    className="flex size-7.5 flex-none items-center justify-center rounded-full border-[1.5px] bg-surface-3 text-[11px] font-bold"
                    style={{ borderColor: b.cor, color: b.cor }}
                  >
                    <ConteudoDoAvatar fotoUrl={b.fotoUrl}>{b.iniciais}</ConteudoDoAvatar>
                  </div>
                  <div className="min-w-0">
                    <div className="truncate text-[13px] font-semibold">{b.nome}</div>
                    <div className="text-[11px] text-muted-2">
                      {n} atendimentos · ★ {formatNota(b.notaMedia)}
                    </div>
                  </div>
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
            {isHoje && nowMin >= 480 && nowMin <= 1200 && (
              <div className="absolute right-0 left-14 z-5 h-[1.5px] bg-red" style={{ top: topFromMinutes(nowMin) }}>
                <div className="absolute -top-[3.5px] -left-[5px] size-2 rounded-full bg-red" />
              </div>
            )}
            {barbeiros.map((b) => (
              <div key={b.id} className="relative min-w-0 flex-1 border-l border-border">
                {distribuirEmFaixas(agendamentos.filter((a) => a.barbeiroId === b.id)).map(
                  ({ item: a, faixa, faixas }) => {
                    const meta = STATUS_META[a.status] ?? STATUS_META.agendado
                    const bloqueio = a.status === 'bloqueio'
                    const cancelado = a.status === 'cancelado'
                    return (
                      <button
                        key={a.id}
                        disabled={bloqueio}
                        onClick={() => setSelecionado(a)}
                        className={`absolute z-2 overflow-hidden rounded-md border-l-[3px] px-2 py-1.5 text-left ${meta.bg} ${meta.borderLeft} ${bloqueio ? 'cursor-default' : 'cursor-pointer hover:brightness-125'} ${cancelado ? 'border-dashed opacity-70' : ''}`}
                        style={{
                          top: topFromMinutes(a.inicioMin),
                          height: heightFromDuration(a.duracaoMin) - 3,
                          left: `calc(${(faixa / faixas) * 100}% + 6px)`,
                          width: `calc(${100 / faixas}% - 12px)`,
                        }}
                      >
                        <div className="flex items-baseline justify-between gap-1.5">
                          <span className={`text-[10.5px] font-bold ${meta.text}`}>
                            {Math.floor(a.inicioMin / 60)}:{String(a.inicioMin % 60).padStart(2, '0')}
                          </span>
                          <span className={`text-[9.5px] whitespace-nowrap ${meta.text}`}>
                            {cancelado ? 'cancelado' : a.assinante ? '⭐ Assinante' : a.pago ? '💳 Pago' : ''}
                          </span>
                        </div>
                        {!bloqueio && (
                          <div
                            className={`mt-0.5 truncate text-[11.5px] font-semibold ${cancelado ? 'text-muted-foreground line-through' : 'text-foreground'}`}
                          >
                            {a.clienteNome}
                          </div>
                        )}
                        <div className={`truncate text-[10.5px] ${meta.text} ${cancelado ? 'line-through' : ''}`}>
                          {a.servicoNome}
                        </div>
                      </button>
                    )
                  },
                )}
              </div>
            ))}
          </div>
          </div>
        </div>
      )}

      <NewAppointmentDialog open={novoOpen} onOpenChange={setNovoOpen} dataInicial={dataISO} />
      <AppointmentSidePanel agendamento={selecionado} onClose={() => setSelecionado(null)} />
      <ListaEsperaSheet data={dataISO} open={esperaOpen} onOpenChange={setEsperaOpen} />
    </div>
  )
}
