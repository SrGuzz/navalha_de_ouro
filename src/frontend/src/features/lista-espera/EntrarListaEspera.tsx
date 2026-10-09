import { useState } from 'react'
import { BellRing } from 'lucide-react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { ApiError } from '@/lib/http'
import { cn } from '@/lib/utils'
import { PERIODOS, useEntrarListaEspera, useListaEspera, useSairListaEspera, type PeriodoEspera } from './api'

interface Props {
  data: string
  servicoId?: string | null
  /** 'any' ou vazio = qualquer profissional. */
  barbeiroId?: string | null
  /** Não há nenhum horário livre no dia (destaca o convite). */
  semHorario: boolean
}

function erroDaApi(erro: unknown): string {
  if (erro instanceof ApiError) {
    const primeiro = erro.errors && Object.values(erro.errors)[0]?.[0]
    return primeiro || erro.message
  }
  return 'Não foi possível entrar na lista de espera. Tente novamente.'
}

/**
 * Convite da lista de espera no passo "Data e horário" do agendamento: o cliente
 * pede o dia e recebe um e-mail quando um horário for liberado.
 */
export function EntrarListaEspera({ data, servicoId, barbeiroId, semHorario }: Props) {
  const { data: pedidos = [] } = useListaEspera()
  const entrar = useEntrarListaEspera()
  const sair = useSairListaEspera()
  const [aberto, setAberto] = useState(false)
  const [periodo, setPeriodo] = useState<PeriodoEspera>('qualquer')

  const jaNaLista = Array.isArray(pedidos) ? pedidos.find((p) => p.data === data) : undefined

  if (jaNaLista) {
    return (
      <div role="status" className="mt-3.5 flex flex-wrap items-center gap-2 rounded-xl border border-gold/40 bg-gold/5 p-3 text-[12.5px]">
        <BellRing className="size-4 text-gold" aria-hidden />
        <span className="flex-1">Você está na lista de espera deste dia. Avisaremos por e-mail se abrir um horário.</span>
        <button
          type="button"
          className="text-[12px] font-semibold text-muted-foreground hover:text-foreground"
          disabled={sair.isPending}
          onClick={() =>
            sair.mutate(jaNaLista.id, {
              onSuccess: () => toast.success('Você saiu da lista de espera.'),
              onError: (e) => toast.error(erroDaApi(e)),
            })
          }
        >
          Sair da lista
        </button>
      </div>
    )
  }

  if (!aberto) {
    return semHorario ? (
      <div className="mt-3.5 rounded-xl border border-border bg-surface-2 p-3.5 text-center text-[13px]">
        <div className="font-semibold">Nenhum horário livre neste dia.</div>
        <p className="mt-0.5 text-[12px] text-muted-foreground">Entre na lista de espera e avisamos se alguém desmarcar.</p>
        <Button type="button" size="sm" className="mt-2.5" onClick={() => setAberto(true)}>
          <BellRing className="size-4" />
          Entrar na lista de espera
        </Button>
      </div>
    ) : (
      <button
        type="button"
        onClick={() => setAberto(true)}
        className="mt-3 text-[12px] font-semibold text-gold hover:underline"
      >
        Nenhum horário bom? Entre na lista de espera
      </button>
    )
  }

  return (
    <div className="mt-3.5 rounded-xl border border-border bg-surface-2 p-3.5 text-[13px]">
      <div className="font-semibold">Lista de espera</div>
      <p className="mt-0.5 text-[12px] text-muted-foreground">Qual período serve para você?</p>
      <div className="mt-2 flex flex-wrap gap-1.5" role="radiogroup" aria-label="Período">
        {(Object.keys(PERIODOS) as PeriodoEspera[]).map((p) => (
          <button
            key={p}
            type="button"
            role="radio"
            aria-checked={periodo === p}
            onClick={() => setPeriodo(p)}
            className={cn(
              'rounded-full border px-3 py-1 text-[12px]',
              periodo === p ? 'border-gold bg-gold text-primary-foreground' : 'border-border text-foreground/80',
            )}
          >
            {PERIODOS[p]}
          </button>
        ))}
      </div>
      <div className="mt-3 flex justify-end gap-2">
        <Button type="button" variant="ghost" size="sm" onClick={() => setAberto(false)} disabled={entrar.isPending}>
          Cancelar
        </Button>
        <Button
          type="button"
          size="sm"
          disabled={entrar.isPending}
          onClick={() =>
            entrar.mutate(
              {
                data,
                servicoId: servicoId || null,
                barbeiroId: barbeiroId && barbeiroId !== 'any' ? barbeiroId : null,
                periodo,
              },
              {
                onSuccess: () => {
                  toast.success('Pronto! Avisaremos por e-mail se abrir um horário.')
                  setAberto(false)
                },
                onError: (e) => toast.error(erroDaApi(e)),
              },
            )
          }
        >
          {entrar.isPending ? 'Entrando…' : 'Confirmar'}
        </Button>
      </div>
    </div>
  )
}
