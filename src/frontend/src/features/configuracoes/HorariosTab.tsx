import { useEffect, useRef, useState } from 'react'
import { toast } from 'sonner'
import { BarChart3, CalendarClock, CalendarDays, ChevronDown, Clock, Copy } from 'lucide-react'
import { AvisoAlteracoesNaoSalvas } from '@/components/shared/AvisoAlteracoesNaoSalvas'
import { Button } from '@/components/ui/button'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { Switch } from '@/components/ui/switch'
import { DIAS_LONGOS, formatarMinutos } from '@/lib/expediente'
import { cn } from '@/lib/utils'
import type { HorarioFuncionamento } from '@/types/domain'
import { useBarbearia, useUpdateBarbearia } from './api'
import {
  SEMANA_DE_SEGUNDA,
  copiarHorario,
  errosDosHorarios,
  horariosIguais,
  opcoesDeHora,
  primeiroDiaAberto,
  resumoDaSemana,
} from './horarios'
import { BarraDeAcoes, LayoutConfig, NotaConfig, ResumoConfig, SecaoConfig } from './ui'

const faixa = (h: HorarioFuncionamento) => `${formatarMinutos(h.inicioMin)} – ${formatarMinutos(h.fimMin)}`

/**
 * Horários de funcionamento: rascunho local salvo de uma vez, comparado sempre
 * com o que veio do banco. Dia fechado guarda o horário para reabrir. O resumo
 * da semana acompanha o que está sendo editado.
 */
export function HorariosTab() {
  const { data: barbearia } = useBarbearia()
  const salvarBarbearia = useUpdateBarbearia()
  const [horarios, setHorarios] = useState<HorarioFuncionamento[] | null>(null)
  const horariosSalvos = barbearia?.horarios ?? []
  const editaveis = horarios ?? horariosSalvos
  const alterado = horarios !== null && !horariosIguais(horarios, horariosSalvos)
  const erros = errosDosHorarios(editaveis)
  const validos = erros.every((e) => e === null)
  const salvando = useRef(false)
  const [salvoAgora, setSalvoAgora] = useState(false)
  const resumo = resumoDaSemana(editaveis)
  const base = primeiroDiaAberto(editaveis)

  // "Horários salvos" some depois de alguns segundos ou ao mexer de novo.
  useEffect(() => {
    if (!salvoAgora) return
    const t = window.setTimeout(() => setSalvoAgora(false), 4000)
    return () => window.clearTimeout(t)
  }, [salvoAgora])

  function mudar(proximos: HorarioFuncionamento[]) {
    setSalvoAgora(false)
    setHorarios(proximos)
  }

  function alterarDia(indice: number, mudanca: Partial<HorarioFuncionamento>) {
    mudar(editaveis.map((h, i) => (i === indice ? { ...h, ...mudanca } : h)))
  }

  function copiar(origem: number, destinos: number[], aviso: string) {
    mudar(copiarHorario(editaveis, origem, destinos))
    toast.success(aviso)
  }

  function salvar() {
    if (!alterado || !validos || salvando.current) return
    salvando.current = true
    salvarBarbearia.mutate(
      { horarios: editaveis },
      {
        onSuccess: () => {
          toast.success('Horário de funcionamento atualizado')
          setHorarios(null) // volta a espelhar o servidor (já com o que foi gravado)
          setSalvoAgora(true)
        },
        // Erro: o rascunho fica como está para tentar de novo (a mensagem vem do aviso global).
        onError: () => {},
        onSettled: () => {
          salvando.current = false
        },
      },
    )
  }

  const outrosAbertos = (origem: number) => resumo.abertos.filter((d) => d !== origem)

  return (
    <div>
      <LayoutConfig
        resumo={
          <>
            <ResumoConfig icone={BarChart3} titulo="Resumo semanal" descricao="Os horários configurados e a carga da semana.">
              <div className="grid grid-cols-2 gap-2.5">
                <div className="rounded-xl border border-border bg-surface-1/60 p-3">
                  <CalendarDays className="size-5 text-gold" aria-hidden />
                  <div className="mt-1.5 text-[20px] leading-tight font-bold text-ink">
                    {resumo.abertos.length} {resumo.abertos.length === 1 ? 'dia' : 'dias'}
                  </div>
                  <div className="text-[11.5px] text-muted-foreground">de funcionamento</div>
                  <div className="mt-1.5 inline-block rounded-full bg-green/12 px-2 py-0.5 text-[10.5px] font-semibold text-green-soft">
                    {resumo.faixa}
                  </div>
                </div>
                <div className="rounded-xl border border-border bg-surface-1/60 p-3">
                  <Clock className="size-5 text-gold" aria-hidden />
                  <div className="mt-1.5 text-[20px] leading-tight font-bold text-ink">{formatarMinutos(resumo.minutosNaSemana)}</div>
                  <div className="text-[11.5px] text-muted-foreground">de atendimento por semana</div>
                  {resumo.abertos.length > 0 && (
                    <div className="mt-1.5 text-[11px] text-muted-2">Média de {formatarMinutos(resumo.mediaPorDia)} por dia</div>
                  )}
                </div>
              </div>
              <ul aria-label="Horários da semana" className="mt-3 divide-y divide-border/60 rounded-xl border border-border px-3">
                {SEMANA_DE_SEGUNDA.filter((i) => editaveis[i]).map((i) => {
                  const h = editaveis[i]
                  return (
                  <li key={i} className="flex items-center justify-between gap-3 py-2 text-[12.5px]">
                    <span className={h.aberto ? 'text-foreground' : 'text-muted-2'}>{DIAS_LONGOS[i]}</span>
                    <span className="flex items-center gap-2 tabular-nums">
                      <span aria-hidden className={cn('size-2 rounded-full', h.aberto ? 'bg-green' : 'bg-muted-2/60')} />
                      <span className={h.aberto ? 'text-foreground/90' : 'text-muted-2'}>{h.aberto ? faixa(h) : 'Fechado'}</span>
                    </span>
                  </li>
                  )
                })}
              </ul>
            </ResumoConfig>
            <NotaConfig tom="importante" titulo="Importante">
              Dias fechados não aparecem para os clientes e bloqueiam agendamento — no site e na agenda. As mudanças só
              valem depois de “Salvar horários”.
            </NotaConfig>
          </>
        }
      >
        <SecaoConfig
          id="horarios-atendimento"
          icone={CalendarClock}
          titulo="Horários de atendimento"
          descricao="Defina em quais dias a barbearia abre e o horário de atendimento de cada um."
          acao={
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button type="button" variant="outline" size="sm" disabled={base === null || salvarBarbearia.isPending}>
                  <Copy className="size-3.5" aria-hidden /> Copiar horários <ChevronDown className="size-3.5" aria-hidden />
                </Button>
              </DropdownMenuTrigger>
              {base !== null && (
                <DropdownMenuContent align="end" className="w-72">
                  <DropdownMenuLabel className="text-[11px] font-normal text-muted-foreground">
                    Usando o horário de {DIAS_LONGOS[base]} ({faixa(editaveis[base])})
                  </DropdownMenuLabel>
                  <DropdownMenuItem onSelect={() => copiar(base, resumo.abertos, 'Horário aplicado a todos os dias abertos.')}>
                    Em todos os dias abertos
                  </DropdownMenuItem>
                  <DropdownMenuItem onSelect={() => copiar(base, [1, 2, 3, 4, 5], 'Segunda a sexta abertas com o mesmo horário.')}>
                    Abrir de segunda a sexta
                  </DropdownMenuItem>
                  <DropdownMenuItem onSelect={() => copiar(base, [1, 2, 3, 4, 5, 6], 'Segunda a sábado abertos com o mesmo horário.')}>
                    Abrir de segunda a sábado
                  </DropdownMenuItem>
                </DropdownMenuContent>
              )}
            </DropdownMenu>
          }
        >
          {/* Cabeçalho: sem ele o switch da direita fica sem significado —
              parecia "habilitar edição" em vez de "abre neste dia". */}
          <div className="hidden grid-cols-[120px_minmax(0,1fr)_150px] items-center gap-3 rounded-t-lg border-b border-border bg-surface-1/60 px-3 py-2 text-[11px] font-semibold tracking-wide text-muted-2 uppercase sm:grid">
            <div>Dia</div>
            <div>Horário de atendimento</div>
            <div className="text-right">Abre neste dia?</div>
          </div>

          {/* A semana começa na segunda na tela; os dados seguem 0 = domingo. */}
          {SEMANA_DE_SEGUNDA.filter((idx) => editaveis[idx]).map((idx) => {
              const h = editaveis[idx]
              const erro = erros[idx]
              const idErro = `horario-erro-${idx}`
              return (
                <div
                  key={idx}
                  className="grid grid-cols-[1fr_auto] items-center gap-x-3 gap-y-2 border-b border-border/60 px-3 py-3 last:border-0 sm:grid-cols-[120px_minmax(0,1fr)_150px]"
                >
                  <div className={cn('text-[13.5px] font-semibold', h.aberto ? 'text-foreground' : 'text-muted-2')}>{DIAS_LONGOS[idx]}</div>
                  {/* Dia fechado: os campos ficam desabilitados, mas o horário é
                      guardado para quando o dia voltar a abrir. */}
                  <div className="col-span-2 row-start-2 flex flex-wrap items-center gap-2 text-[13px] sm:col-span-1 sm:row-start-auto">
                    <select
                      aria-label={`Abertura ${DIAS_LONGOS[idx]}`}
                      value={h.inicioMin}
                      disabled={!h.aberto || salvarBarbearia.isPending}
                      aria-invalid={!!erro || undefined}
                      aria-describedby={erro ? idErro : undefined}
                      onChange={(e) => alterarDia(idx, { inicioMin: Number(e.target.value) })}
                      className={cn(
                        'h-9 rounded-lg border bg-surface-3 px-2.5 outline-none focus:border-gold disabled:cursor-not-allowed disabled:opacity-45',
                        erro ? 'border-red' : 'border-border',
                      )}
                    >
                      {opcoesDeHora(h.inicioMin).map((m) => (
                        <option key={m} value={m}>
                          {formatarMinutos(m)}
                        </option>
                      ))}
                    </select>
                    <span className={cn('text-muted-2', !h.aberto && 'opacity-45')}>até</span>
                    <select
                      aria-label={`Fechamento ${DIAS_LONGOS[idx]}`}
                      value={h.fimMin}
                      disabled={!h.aberto || salvarBarbearia.isPending}
                      aria-invalid={!!erro || undefined}
                      aria-describedby={erro ? idErro : undefined}
                      onChange={(e) => alterarDia(idx, { fimMin: Number(e.target.value) })}
                      className={cn(
                        'h-9 rounded-lg border bg-surface-3 px-2.5 outline-none focus:border-gold disabled:cursor-not-allowed disabled:opacity-45',
                        erro ? 'border-red' : 'border-border',
                      )}
                    >
                      {opcoesDeHora(h.fimMin).map((m) => (
                        <option key={m} value={m}>
                          {formatarMinutos(m)}
                        </option>
                      ))}
                    </select>
                    {h.aberto ? (
                      <Button
                        type="button"
                        size="icon-sm"
                        variant="outline"
                        disabled={outrosAbertos(idx).length === 0 || salvarBarbearia.isPending}
                        aria-label={`Copiar o horário de ${DIAS_LONGOS[idx]} para os outros dias abertos`}
                        title="Copiar este horário para os outros dias abertos"
                        onClick={() => copiar(idx, outrosAbertos(idx), `Horário de ${DIAS_LONGOS[idx]} copiado para os outros dias abertos.`)}
                      >
                        <Copy className="size-3.5" aria-hidden />
                      </Button>
                    ) : (
                      <span className="text-[12px] text-muted-2">Não atende neste dia</span>
                    )}
                  </div>
                  {/* O estado vem escrito ao lado do switch: sozinho, um toggle não
                      diz se o que está ligado é "aberto" ou outra coisa. */}
                  <label className="col-start-2 row-start-1 flex cursor-pointer items-center justify-end gap-2 sm:col-start-auto sm:row-start-auto">
                    <span className={cn('text-[12.5px] font-semibold', h.aberto ? 'text-green-soft' : 'text-muted-2')}>
                      {h.aberto ? 'Aberto' : 'Fechado'}
                    </span>
                    <Switch
                      aria-label={`Abrir ${DIAS_LONGOS[idx]}`}
                      checked={h.aberto}
                      disabled={salvarBarbearia.isPending}
                      onCheckedChange={(v) => alterarDia(idx, { aberto: v })}
                    />
                  </label>
                  {erro && (
                    <p id={idErro} role="alert" className="col-span-2 text-[12px] text-red-soft sm:col-start-2 sm:col-end-4">
                      {erro}
                    </p>
                  )}
                </div>
              )
            })}
        </SecaoConfig>
      </LayoutConfig>

      <BarraDeAcoes
        alterado={alterado}
        salvando={salvarBarbearia.isPending}
        onSalvar={salvar}
        onCancelar={() => mudar(horariosSalvos)}
        podeSalvar={alterado && validos}
        rotuloSalvar="Salvar horários"
        salvoAgora={salvoAgora}
        mensagemSalvo="Horários salvos"
      />
      <AvisoAlteracoesNaoSalvas
        ativo={alterado}
        mensagem="Você alterou os horários de funcionamento e ainda não salvou. Se sair agora, as alterações serão perdidas."
      />
    </div>
  )
}
