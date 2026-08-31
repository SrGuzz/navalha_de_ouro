import { useState } from 'react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Switch } from '@/components/ui/switch'
import { Label } from '@/components/ui/label'
import { Input } from '@/components/ui/input'
import { cn } from '@/lib/utils'
import { useAppointmentSettings, useUpdateAppointmentSettings, type AppointmentSettings } from './api'
import { QueryError } from '@/components/shared/QueryError'

const SLOTS = [15, 20, 30, 45, 60]
const ANTECEDENCIAS = [0, 30, 60, 120] // minutos
const CANCELAMENTOS = [1, 2, 4, 24] // horas

function rotuloMin(min: number): string {
  if (min === 0) return 'Sem mínimo'
  if (min < 60) return `${min} min`
  return `${min / 60}h`
}

export function RegrasAgendamentoTab() {
  const { data, isLoading, isError, error, refetch } = useAppointmentSettings()
  const salvar = useUpdateAppointmentSettings()

  // Rascunho local: espelha o servidor até o usuário mexer.
  const [rascunho, setRascunho] = useState<AppointmentSettings | null>(null)
  const atual = rascunho ?? data ?? null

  if (isError) {
    return <div className="max-w-160"><QueryError error={error} onRetry={() => refetch()} /></div>
  }
  if (isLoading || !atual) {
    return <div className="max-w-160 rounded-xl border border-border bg-surface-2 p-5 text-sm text-muted-foreground">Carregando…</div>
  }

  function set(patch: Partial<AppointmentSettings>) {
    setRascunho({ ...(atual as AppointmentSettings), ...patch })
  }

  function onSalvar() {
    salvar.mutate(atual as AppointmentSettings, {
      onSuccess: () => {
        toast.success('Regras de agendamento salvas')
        setRascunho(null)
      },
      // Em erro (ex.: 422), descarta o rascunho recusado para a UI voltar ao
      // último valor confirmado pelo backend — sem estado fantasma. A mensagem
      // vem do handler global de mutação.
      onError: () => setRascunho(null),
    })
  }

  return (
    <div className="max-w-160 space-y-6 rounded-xl border border-border bg-surface-2 p-5">
      <div>
        <div className="mb-1.5 text-[13.5px] font-semibold">Intervalo entre horários</div>
        <div className="mb-2.5 text-[12.5px] text-muted-foreground">De quanto em quanto tempo os horários são oferecidos.</div>
        <div className="flex flex-wrap gap-2">
          {SLOTS.map((v) => (
            <button
              key={v}
              onClick={() => set({ slotMinutes: v })}
              className={cn(
                'rounded-lg border px-4 py-2 text-[13px]',
                v === atual.slotMinutes ? 'border-[1.5px] border-gold bg-gold-soft font-semibold text-ink-gold' : 'border-border text-muted-foreground',
              )}
            >
              {v} min
            </button>
          ))}
        </div>
      </div>

      <div>
        <div className="mb-1.5 text-[13.5px] font-semibold">Antecedência mínima</div>
        <div className="mb-2.5 text-[12.5px] text-muted-foreground">Quanto tempo antes o cliente ainda pode marcar.</div>
        <div className="flex flex-wrap gap-2">
          {ANTECEDENCIAS.map((v) => (
            <button
              key={v}
              onClick={() => set({ minAdvanceMinutes: v })}
              className={cn(
                'rounded-lg border px-4 py-2 text-[13px]',
                v === atual.minAdvanceMinutes ? 'border-[1.5px] border-gold bg-gold-soft font-semibold text-ink-gold' : 'border-border text-muted-foreground',
              )}
            >
              {rotuloMin(v)}
            </button>
          ))}
        </div>
      </div>

      <div>
        <Label htmlFor="max-advance" className="mb-1.5 text-[13.5px] font-semibold">
          Janela de agendamento (dias)
        </Label>
        <div className="mb-2.5 text-[12.5px] text-muted-foreground">Com quantos dias de antecedência, no máximo, é possível marcar.</div>
        <Input
          id="max-advance"
          type="number"
          min={1}
          max={365}
          className="max-w-32"
          value={atual.maxAdvanceDays}
          onChange={(e) => set({ maxAdvanceDays: Number(e.target.value) })}
        />
      </div>

      <div>
        <div className="mb-2.5 text-[13.5px] font-semibold">Cancelamento com crédito integral</div>
        <div className="mb-2.5 flex items-center justify-between">
          <span className="text-[12.5px] text-muted-foreground">Permitir que o cliente cancele</span>
          <Switch
            aria-label="Permitir cancelamento"
            checked={atual.allowCancellation}
            onCheckedChange={(v) => set({ allowCancellation: v })}
          />
        </div>
        {atual.allowCancellation && (
          <div className="flex flex-wrap gap-2">
            {CANCELAMENTOS.map((v) => (
              <button
                key={v}
                onClick={() => set({ cancellationLimitHours: v })}
                className={cn(
                  'rounded-lg border px-4 py-2 text-[13px]',
                  v === atual.cancellationLimitHours ? 'border-[1.5px] border-gold bg-gold-soft font-semibold text-ink-gold' : 'border-border text-muted-foreground',
                )}
              >
                {v}h antes
              </button>
            ))}
          </div>
        )}
      </div>

      <div className="space-y-3">
        <label className="flex items-center justify-between">
          <span className="text-[12.5px] text-muted-foreground">Permitir remarcação pelo cliente</span>
          <Switch aria-label="Permitir remarcação" checked={atual.allowReschedule} onCheckedChange={(v) => set({ allowReschedule: v })} />
        </label>
        <label className="flex items-center justify-between">
          <span className="text-[12.5px] text-muted-foreground">Permitir agendar “sem preferência” de barbeiro</span>
          <Switch aria-label="Permitir sem preferência" checked={atual.allowNoPreference} onCheckedChange={(v) => set({ allowNoPreference: v })} />
        </label>
        <label className="flex items-center justify-between">
          <span className="text-[12.5px] text-muted-foreground">Exigir telefone verificado para agendar online</span>
          <Switch aria-label="Exigir telefone verificado" checked={atual.requireVerifiedPhone} onCheckedChange={(v) => set({ requireVerifiedPhone: v })} />
        </label>
      </div>

      <Button onClick={onSalvar} disabled={salvar.isPending || !rascunho}>
        Salvar regras
      </Button>
    </div>
  )
}
