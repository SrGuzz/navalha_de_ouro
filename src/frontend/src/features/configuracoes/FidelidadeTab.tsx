import { useState } from 'react'
import { Link } from 'react-router-dom'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Switch } from '@/components/ui/switch'
import { QueryError } from '@/components/shared/QueryError'
import { cn } from '@/lib/utils'
import type { FidelidadeConfig } from '@/types/domain'
import { useFidelidadeSettings, useUpdateFidelidadeSettings } from './api'

const METAS = [5, 8, 10, 12, 15]
const META_MIN = 3
const META_MAX = 30

/**
 * Cartão fidelidade: a barbearia decide se oferece e quantos selos completam o
 * cartão. Quais serviços contam selo é definido em cada serviço.
 */
export function FidelidadeTab() {
  const { data, isLoading, isError, error, refetch } = useFidelidadeSettings()
  const salvar = useUpdateFidelidadeSettings()
  const [rascunho, setRascunho] = useState<FidelidadeConfig | null>(null)
  const atual = rascunho ?? data ?? null

  if (isError) {
    return <div className="max-w-160"><QueryError error={error} onRetry={() => refetch()} /></div>
  }
  if (isLoading || !atual) {
    return <div className="max-w-160 rounded-xl border border-border bg-surface-2 p-5 text-sm text-muted-foreground">Carregando…</div>
  }

  const set = (patch: Partial<FidelidadeConfig>) => setRascunho({ ...(atual as FidelidadeConfig), ...patch })
  const metaValida = Number.isInteger(atual.meta) && atual.meta >= META_MIN && atual.meta <= META_MAX

  function onSalvar() {
    salvar.mutate(atual as FidelidadeConfig, {
      onSuccess: () => {
        toast.success('Fidelidade atualizada')
        setRascunho(null)
      },
      onError: () => setRascunho(null),
    })
  }

  return (
    <div className="max-w-160 space-y-6 rounded-xl border border-border bg-surface-2 p-5">
      <label className="flex items-start justify-between gap-4">
        <span>
          <span className="block text-[13.5px] font-semibold">Oferecer cartão fidelidade</span>
          <span className="mt-1 block text-[12.5px] text-muted-foreground">
            O cliente ganha um selo a cada atendimento concluído de um serviço que conta selo. Desligado, o cartão some
            para clientes e equipe — os selos já ganhos ficam guardados.
          </span>
        </span>
        <Switch
          aria-label="Oferecer cartão fidelidade"
          checked={atual.ativa}
          onCheckedChange={(v) => set({ ativa: v })}
        />
      </label>

      <div className={cn(!atual.ativa && 'pointer-events-none opacity-50')} aria-disabled={!atual.ativa}>
        <div className="mb-1.5 text-[13.5px] font-semibold">Selos para completar o cartão</div>
        <div className="mb-2.5 text-[12.5px] text-muted-foreground">
          Ao completar, o cliente ganha 1 corte grátis.
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {METAS.map((m) => (
            <button
              key={m}
              type="button"
              onClick={() => set({ meta: m })}
              className={cn(
                'rounded-lg border px-3.5 py-2 text-[12.5px]',
                atual.meta === m ? 'border-gold bg-gold-soft text-gold' : 'border-border text-foreground/80 hover:border-gold',
              )}
            >
              {m} selos
            </button>
          ))}
          <label className="flex items-center gap-2 text-[12.5px] text-muted-foreground">
            Outro:
            <input
              type="number"
              min={META_MIN}
              max={META_MAX}
              aria-label="Quantidade de selos"
              value={atual.meta}
              onChange={(e) => set({ meta: Number(e.target.value) })}
              className="w-16 rounded-lg border border-border bg-surface-3 px-2 py-1.5 text-foreground"
            />
          </label>
        </div>
        {!metaValida && (
          <p className="mt-2 text-[12px] text-red-soft">Use de {META_MIN} a {META_MAX} selos.</p>
        )}

        <div className="mt-4 rounded-lg border border-border bg-surface-3 p-3">
          <div className="mb-2 text-[11.5px] text-muted-foreground">Prévia do cartão</div>
          <div className="flex flex-wrap gap-1.5" aria-hidden>
            {Array.from({ length: metaValida ? atual.meta : 0 }, (_, i) => (
              <span key={i} className={cn('size-4 rounded-full border', i < 3 ? 'border-gold bg-gold' : 'border-border bg-surface-2')} />
            ))}
          </div>
        </div>

        <p className="mt-4 text-[12.5px] text-muted-foreground">
          Quais serviços contam selo você escolhe em{' '}
          <Link to="/admin/servicos" className="font-semibold text-gold hover:underline">
            Serviços
          </Link>
          , ao editar cada um.
        </p>
      </div>

      <Button onClick={onSalvar} disabled={!rascunho || !metaValida || salvar.isPending}>
        Salvar
      </Button>
    </div>
  )
}
