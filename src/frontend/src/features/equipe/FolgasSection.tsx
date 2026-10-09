import { useMemo, useState } from 'react'
import { addDays, addYears, format, parseISO } from 'date-fns'
import { CalendarOff, Trash2 } from 'lucide-react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { DatePicker } from '@/components/ui/date-picker'
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Switch } from '@/components/ui/switch'
import { formatarMinutos } from '@/lib/expediente'
import { formatDateShort } from '@/lib/format'
import { mensagemErro } from '@/lib/http'
import type { Barbeiro, ExcecaoAgenda } from '@/types/domain'
import { useCriarExcecao, useExcecoesAgenda, useRemoverExcecoes } from './folgas-api'

const TIPOS: { valor: ExcecaoAgenda['tipo']; rotulo: string }[] = [
  { valor: 'folga', rotulo: 'Folga' },
  { valor: 'ferias', rotulo: 'Férias' },
  { valor: 'feriado', rotulo: 'Feriado' },
  { valor: 'ausencia', rotulo: 'Ausência' },
  { valor: 'bloqueio', rotulo: 'Bloqueio de horário' },
]
const ROTULO_TIPO = Object.fromEntries(TIPOS.map((t) => [t.valor, t.rotulo])) as Record<ExcecaoAgenda['tipo'], string>

/** Meia em meia hora, das 6h às 23h. */
const OPCOES_HORA = Array.from({ length: 35 }, (_, i) => 360 + i * 30)

const iso = (d: Date) => format(d, 'yyyy-MM-dd')

/** Dias seguidos com a mesma folga viram um item só ("12/07 a 20/07"). */
type Grupo = { ids: string[]; de: string; ate: string; base: ExcecaoAgenda }

function agrupar(excecoes: ExcecaoAgenda[]): Grupo[] {
  const ordenadas = [...excecoes].sort((a, b) => a.data.localeCompare(b.data))
  const grupos: Grupo[] = []
  for (const e of ordenadas) {
    const ultimo = grupos.find(
      (g) =>
        g.base.barbeiroId === e.barbeiroId &&
        g.base.tipo === e.tipo &&
        g.base.motivo === e.motivo &&
        g.base.diaInteiro === e.diaInteiro &&
        g.base.inicioMin === e.inicioMin &&
        g.base.fimMin === e.fimMin &&
        iso(addDays(parseISO(g.ate), 1)) === e.data,
    )
    if (ultimo) {
      ultimo.ids.push(e.id)
      ultimo.ate = e.data
    } else {
      grupos.push({ ids: [e.id], de: e.data, ate: e.data, base: e })
    }
  }
  return grupos
}

/**
 * Folgas, férias e feriados da equipe. Os dias cadastrados somem dos horários
 * livres do site; horários já marcados no período não são cancelados — a
 * equipe é avisada para remarcar com o cliente.
 */
export function FolgasSection({ barbeiros }: { barbeiros: Barbeiro[] }) {
  const hoje = useMemo(() => new Date(), [])
  const { data: excecoes = [], isLoading } = useExcecoesAgenda(iso(hoje), iso(addYears(hoje, 1)))
  const remover = useRemoverExcecoes()
  const [aberto, setAberto] = useState(false)

  const grupos = agrupar(excecoes)
  const nomeDe = (id: string | null) => (id ? (barbeiros.find((b) => b.id === id)?.nome ?? 'Profissional') : 'Toda a barbearia')

  return (
    <section className="mb-4 overflow-hidden rounded-xl border border-border bg-surface-1">
      <div className="flex flex-wrap items-center justify-between gap-2.5 border-b border-border px-4 py-3">
        <div>
          <div className="text-[13.5px] font-semibold">Folgas, férias e feriados</div>
          <div className="text-[12px] text-muted-foreground">Esses dias e horários não aparecem para agendamento.</div>
        </div>
        <Button size="sm" onClick={() => setAberto(true)}>
          + Adicionar
        </Button>
      </div>

      {isLoading ? (
        <p className="px-4 py-5 text-[13px] text-muted-foreground">Carregando…</p>
      ) : grupos.length === 0 ? (
        <div className="flex items-center gap-3 px-4 py-5 text-[13px] text-muted-foreground">
          <CalendarOff className="size-4 text-muted-2" aria-hidden />
          Nenhuma folga ou feriado cadastrado daqui para frente.
        </div>
      ) : (
        <ul className="divide-y divide-border">
          {grupos.map((g) => (
            <li key={g.ids[0]} className="flex flex-wrap items-center gap-x-4 gap-y-1 px-4 py-3 text-[13px]">
              <span className="min-w-36 font-semibold">
                {g.de === g.ate ? formatDateShort(parseISO(g.de)) : `${formatDateShort(parseISO(g.de))} a ${formatDateShort(parseISO(g.ate))}`}
              </span>
              <span className="text-gold">{ROTULO_TIPO[g.base.tipo]}</span>
              <span className="text-foreground/85">{nomeDe(g.base.barbeiroId)}</span>
              <span className="text-muted-foreground">
                {g.base.diaInteiro || g.base.inicioMin == null || g.base.fimMin == null
                  ? 'Dia inteiro'
                  : `${formatarMinutos(g.base.inicioMin)}–${formatarMinutos(g.base.fimMin)}`}
                {g.base.motivo ? ` · ${g.base.motivo}` : ''}
              </span>
              <button
                type="button"
                aria-label={`Remover ${ROTULO_TIPO[g.base.tipo]} de ${nomeDe(g.base.barbeiroId)}`}
                disabled={remover.isPending}
                onClick={() =>
                  remover.mutate(g.ids, {
                    onSuccess: () => toast.success('Removido. Os horários voltaram a ficar livres.'),
                    onError: (e) => toast.error(mensagemErro(e)),
                  })
                }
                className="ml-auto rounded-md p-1.5 text-muted-2 hover:bg-surface-3 hover:text-red-soft"
              >
                <Trash2 className="size-4" />
              </button>
            </li>
          ))}
        </ul>
      )}

      <NovaFolgaDialog open={aberto} onOpenChange={setAberto} barbeiros={barbeiros.filter((b) => b.ativo)} />
    </section>
  )
}

function NovaFolgaDialog({
  open,
  onOpenChange,
  barbeiros,
}: {
  open: boolean
  onOpenChange: (v: boolean) => void
  barbeiros: Barbeiro[]
}) {
  const criar = useCriarExcecao()
  const amanha = iso(addDays(new Date(), 1))
  const [barbeiroId, setBarbeiroId] = useState<string>('todos')
  const [tipo, setTipo] = useState<ExcecaoAgenda['tipo']>('folga')
  const [de, setDe] = useState(amanha)
  const [ate, setAte] = useState('')
  const [diaInteiro, setDiaInteiro] = useState(true)
  const [inicioMin, setInicioMin] = useState(720)
  const [fimMin, setFimMin] = useState(780)
  const [motivo, setMotivo] = useState('')
  const [erro, setErro] = useState<string | null>(null)

  function limpar() {
    setBarbeiroId('todos')
    setTipo('folga')
    setDe(amanha)
    setAte('')
    setDiaInteiro(true)
    setMotivo('')
    setErro(null)
  }

  function salvar() {
    setErro(null)
    if (!de) return setErro('Escolha a data.')
    if (ate && ate < de) return setErro('O último dia precisa ser depois do primeiro.')
    if (!diaInteiro && fimMin <= inicioMin) return setErro('O fim precisa ser depois do início.')

    criar.mutate(
      {
        barbeiroId: barbeiroId === 'todos' ? null : barbeiroId,
        data: de,
        ...(ate && ate !== de ? { ate } : {}),
        diaInteiro,
        ...(diaInteiro ? {} : { inicioMin, fimMin }),
        tipo,
        ...(motivo.trim() ? { motivo: motivo.trim() } : {}),
      },
      {
        onSuccess: (r) => {
          const n = r.agendamentosAfetados
          if (n > 0) {
            toast.warning(
              `Cadastrado. ${n} ${n === 1 ? 'horário já marcado cai' : 'horários já marcados caem'} nesse período: remarque ou cancele na agenda.`,
            )
          } else {
            toast.success('Cadastrado. Esses horários não aparecem mais para agendamento.')
          }
          limpar()
          onOpenChange(false)
        },
        onError: (e) => setErro(mensagemErro(e)),
      },
    )
  }

  const select = 'w-full rounded-md border border-border bg-surface-3 px-2.5 py-2 text-[13px] outline-none focus:border-gold'

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle>Adicionar folga, férias ou feriado</DialogTitle>
        </DialogHeader>

        <div className="space-y-3.5">
          <div className="grid gap-3 sm:grid-cols-2">
            <div>
              <Label htmlFor="folga-quem" className="mb-1.5 text-xs font-semibold">
                Para quem
              </Label>
              <select id="folga-quem" value={barbeiroId} onChange={(e) => setBarbeiroId(e.target.value)} className={select}>
                <option value="todos">Toda a barbearia</option>
                {barbeiros.map((b) => (
                  <option key={b.id} value={b.id}>
                    {b.nome}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <Label htmlFor="folga-tipo" className="mb-1.5 text-xs font-semibold">
                Tipo
              </Label>
              <select id="folga-tipo" value={tipo} onChange={(e) => setTipo(e.target.value as ExcecaoAgenda['tipo'])} className={select}>
                {TIPOS.map((t) => (
                  <option key={t.valor} value={t.valor}>
                    {t.rotulo}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="grid gap-3 sm:grid-cols-2">
            <div>
              <Label htmlFor="folga-de" className="mb-1.5 text-xs font-semibold">
                Dia
              </Label>
              <DatePicker id="folga-de" value={de} onChange={setDe} disabled={{ before: new Date() }} />
            </div>
            <div>
              <Label htmlFor="folga-ate" className="mb-1.5 text-xs font-semibold">
                Até (opcional)
              </Label>
              <DatePicker
                id="folga-ate"
                value={ate}
                onChange={setAte}
                placeholder="Só um dia"
                disabled={de ? { before: parseISO(de) } : { before: new Date() }}
              />
            </div>
          </div>

          <div>
            <div className="flex items-center justify-between gap-3">
              <Label htmlFor="folga-dia-inteiro" className="text-xs font-semibold">
                Dia inteiro
              </Label>
              <Switch id="folga-dia-inteiro" checked={diaInteiro} onCheckedChange={setDiaInteiro} />
            </div>
            {!diaInteiro && (
              <div className="mt-1.5 flex items-center gap-1.5 text-[13px]">
                <select aria-label="Início do bloqueio" value={inicioMin} onChange={(e) => setInicioMin(Number(e.target.value))} className={select}>
                  {OPCOES_HORA.map((m) => (
                    <option key={m} value={m}>
                      {formatarMinutos(m)}
                    </option>
                  ))}
                </select>
                <span className="text-muted-2">—</span>
                <select aria-label="Fim do bloqueio" value={fimMin} onChange={(e) => setFimMin(Number(e.target.value))} className={select}>
                  {OPCOES_HORA.map((m) => (
                    <option key={m} value={m}>
                      {formatarMinutos(m)}
                    </option>
                  ))}
                </select>
              </div>
            )}
          </div>

          <div>
            <Label htmlFor="folga-motivo" className="mb-1.5 text-xs font-semibold">
              Observação (opcional)
            </Label>
            <Input id="folga-motivo" value={motivo} maxLength={200} onChange={(e) => setMotivo(e.target.value)} placeholder="Ex.: Carnaval, curso, consulta" />
          </div>

          {erro && <p className="text-[12.5px] text-red-soft">{erro}</p>}
        </div>

        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)}>
            Cancelar
          </Button>
          <Button onClick={salvar} disabled={criar.isPending}>
            {criar.isPending ? 'Salvando…' : 'Salvar'}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
