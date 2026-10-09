import { useState } from 'react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Switch } from '@/components/ui/switch'
import { QueryError } from '@/components/shared/QueryError'
import { cn } from '@/lib/utils'
import {
  usePaymentSettings,
  useProtecaoFaltas,
  useUpdatePaymentSettings,
  useUpdateProtecaoFaltas,
  type PaymentSettings,
  type ProtecaoFaltasConfig,
} from './api'

const SINAL: { valor: ProtecaoFaltasConfig['sinalObrigatorio']; rotulo: string; ajuda: string }[] = [
  { valor: 'nao', rotulo: 'Não exigir', ajuda: 'O cliente pode escolher pagar na barbearia.' },
  { valor: 'faltosos', rotulo: 'Só de quem já faltou', ajuda: 'Quem tem faltas registradas paga online para agendar.' },
  { valor: 'todos', rotulo: 'De todos', ajuda: 'Todo agendamento online é confirmado com pagamento.' },
]

type Rascunho = Pick<ProtecaoFaltasConfig, 'sinalObrigatorio' | 'faltasParaSinal' | 'faltasParaBloqueio' | 'cancelamentoTardio'>
type RascunhoSinal = Pick<PaymentSettings, 'requireDeposit' | 'depositType' | 'depositValue'>

function Opcao({ ativo, onClick, disabled, children }: { ativo: boolean; onClick: () => void; disabled?: boolean; children: React.ReactNode }) {
  return (
    <button
      type="button"
      role="radio"
      aria-checked={ativo}
      disabled={disabled}
      onClick={onClick}
      className={cn(
        'rounded-lg border px-3 py-2 text-left text-[12.5px] disabled:cursor-not-allowed disabled:opacity-50',
        ativo ? 'border-gold bg-gold-soft text-ink-gold' : 'border-border hover:border-gold/60',
      )}
    >
      {children}
    </button>
  )
}

/**
 * Proteção contra faltas: sinal online obrigatório, valor do sinal, o que fazer
 * no cancelamento em cima da hora e bloqueio automático de quem falta muito.
 * As faltas contam quando a equipe marca "Não compareceu" na agenda.
 */
export function ProtecaoFaltasTab() {
  const protecao = useProtecaoFaltas()
  const pagamento = usePaymentSettings()
  const salvarProtecao = useUpdateProtecaoFaltas()
  const salvarPagamento = useUpdatePaymentSettings()
  const [rascunho, setRascunho] = useState<Rascunho | null>(null)
  const [rascunhoSinal, setRascunhoSinal] = useState<RascunhoSinal | null>(null)

  if (protecao.isError) {
    return <div className="max-w-160"><QueryError error={protecao.error} onRetry={() => protecao.refetch()} /></div>
  }
  if (!protecao.data || !pagamento.data) {
    return <div className="max-w-160 rounded-xl border border-border bg-surface-2 p-5 text-sm text-muted-foreground">Carregando…</div>
  }

  const cfg = protecao.data
  const atual: Rascunho = rascunho ?? cfg
  const sinal: RascunhoSinal = rascunhoSinal ?? pagamento.data
  const online = cfg.pagamentoOnlineAtivo
  const alterado = rascunho !== null || rascunhoSinal !== null

  function set(patch: Partial<Rascunho>) {
    setRascunho({ ...atual, ...patch })
  }

  async function onSalvar() {
    try {
      if (rascunhoSinal) {
        await salvarPagamento.mutateAsync({
          requireDeposit: sinal.requireDeposit,
          depositType: sinal.depositType ?? 'fixed',
          depositValue: sinal.depositValue,
        })
        setRascunhoSinal(null)
      }
      if (rascunho) {
        await salvarProtecao.mutateAsync(rascunho)
        setRascunho(null)
      }
      toast.success('Proteção contra faltas salva')
    } catch {
      // A mensagem do 422 vem do handler global; volta ao que o servidor confirmou.
      setRascunho(null)
      setRascunhoSinal(null)
    }
  }

  const salvando = salvarProtecao.isPending || salvarPagamento.isPending

  return (
    <div className="max-w-160 space-y-4">
      <section className="space-y-3 rounded-xl border border-border bg-surface-2 p-5">
        <div>
          <h2 className="text-[13.5px] font-semibold">Sinal para agendar online</h2>
          <p className="text-[12.5px] text-muted-foreground">
            Com sinal, o horário só é confirmado com pagamento por PIX ou cartão. A equipe continua encaixando no balcão.
          </p>
        </div>
        {!online && (
          <div role="status" className="rounded-lg border border-gold/40 bg-gold/5 p-3 text-[12.5px]">
            Para exigir sinal, ligue o pagamento online em <b>Integrações</b>.
          </div>
        )}
        <div className="grid gap-2 sm:grid-cols-3" role="radiogroup" aria-label="Quem paga sinal">
          {SINAL.map((o) => (
            <Opcao key={o.valor} ativo={atual.sinalObrigatorio === o.valor} disabled={!online && o.valor !== 'nao'} onClick={() => set({ sinalObrigatorio: o.valor })}>
              <div className="font-semibold">{o.rotulo}</div>
              <div className="mt-0.5 text-[11px] text-muted-foreground">{o.ajuda}</div>
            </Opcao>
          ))}
        </div>
        {atual.sinalObrigatorio === 'faltosos' && (
          <label className="flex items-center gap-2 text-[12.5px]">
            A partir de
            <Input
              type="number"
              min={1}
              max={10}
              aria-label="Faltas para exigir sinal"
              value={atual.faltasParaSinal}
              onChange={(e) => set({ faltasParaSinal: Number(e.target.value) })}
              className="h-8 w-16"
            />
            falta(s)
          </label>
        )}

        {online && atual.sinalObrigatorio !== 'nao' && (
          <div className="space-y-2 border-t border-border pt-3">
            <div className="flex items-center justify-between gap-3">
              <label htmlFor="so-sinal" className="text-[12.5px]">
                Cobrar só uma parte (sinal) em vez do valor total
              </label>
              <Switch
                id="so-sinal"
                checked={sinal.requireDeposit}
                onCheckedChange={(v) => setRascunhoSinal({ ...sinal, requireDeposit: v })}
              />
            </div>
            {sinal.requireDeposit && (
              <div className="flex flex-wrap items-center gap-2 text-[12.5px]">
                <select
                  aria-label="Tipo do sinal"
                  value={sinal.depositType ?? 'fixed'}
                  onChange={(e) => setRascunhoSinal({ ...sinal, depositType: e.target.value as 'fixed' | 'percent' })}
                  className="rounded-md border border-border bg-surface-3 px-2 py-1.5 outline-none focus:border-gold"
                >
                  <option value="fixed">Valor fixo (R$)</option>
                  <option value="percent">Porcentagem (%)</option>
                </select>
                <Input
                  type="number"
                  min={0}
                  step="0.01"
                  aria-label="Valor do sinal"
                  value={sinal.depositValue}
                  onChange={(e) => setRascunhoSinal({ ...sinal, depositValue: e.target.value })}
                  className="h-8 w-24"
                />
              </div>
            )}
          </div>
        )}
      </section>

      <section className="space-y-3 rounded-xl border border-border bg-surface-2 p-5">
        <div>
          <h2 className="text-[13.5px] font-semibold">Cancelamento em cima da hora</h2>
          <p className="text-[12.5px] text-muted-foreground">
            {cfg.cancellationLimitHours > 0
              ? `O prazo para o cliente cancelar é de ${cfg.cancellationLimitHours}h antes (ajuste em Regras de agendamento).`
              : 'Sem prazo definido: o cliente cancela até a hora do atendimento (ajuste em Regras de agendamento).'}
          </p>
        </div>
        <div className="grid gap-2 sm:grid-cols-2" role="radiogroup" aria-label="Depois do prazo">
          <Opcao ativo={atual.cancelamentoTardio === 'bloquear'} onClick={() => set({ cancelamentoTardio: 'bloquear' })}>
            <div className="font-semibold">Não permitir</div>
            <div className="mt-0.5 text-[11px] text-muted-foreground">Depois do prazo, só a barbearia cancela.</div>
          </Opcao>
          <Opcao ativo={atual.cancelamentoTardio === 'reter_sinal'} onClick={() => set({ cancelamentoTardio: 'reter_sinal' })}>
            <div className="font-semibold">Permitir e reter o sinal</div>
            <div className="mt-0.5 text-[11px] text-muted-foreground">O cliente cancela, mas o valor pago não é devolvido (taxa de cancelamento).</div>
          </Opcao>
        </div>
      </section>

      <section className="space-y-3 rounded-xl border border-border bg-surface-2 p-5">
        <div className="flex items-center justify-between gap-3">
          <div>
            <h2 className="text-[13.5px] font-semibold">Bloqueio automático</h2>
            <p className="text-[12.5px] text-muted-foreground">
              Quem atingir o limite de faltas não agenda mais online. Você desbloqueia na ficha do cliente.
            </p>
          </div>
          <Switch
            aria-label="Bloquear automaticamente"
            checked={atual.faltasParaBloqueio !== null}
            onCheckedChange={(v) => set({ faltasParaBloqueio: v ? (cfg.faltasParaBloqueio ?? 3) : null })}
          />
        </div>
        {atual.faltasParaBloqueio !== null && (
          <label className="flex items-center gap-2 text-[12.5px]">
            Bloquear com
            <Input
              type="number"
              min={1}
              max={20}
              aria-label="Faltas para bloquear"
              value={atual.faltasParaBloqueio}
              onChange={(e) => set({ faltasParaBloqueio: Number(e.target.value) })}
              className="h-8 w-16"
            />
            falta(s)
          </label>
        )}
      </section>

      <div className="flex justify-end gap-2">
        {alterado && (
          <Button type="button" variant="ghost" onClick={() => { setRascunho(null); setRascunhoSinal(null) }} disabled={salvando}>
            Descartar
          </Button>
        )}
        <Button type="button" onClick={onSalvar} disabled={!alterado || salvando}>
          {salvando ? 'Salvando…' : 'Salvar'}
        </Button>
      </div>
    </div>
  )
}
