import { useState } from 'react'
import { toast } from 'sonner'
import { AlarmClock, Ban, BadgeDollarSign, CalendarX2, Lightbulb, ShieldCheck, UserX, Wallet } from 'lucide-react'
import { AvisoAlteracoesNaoSalvas } from '@/components/shared/AvisoAlteracoesNaoSalvas'
import { QueryError } from '@/components/shared/QueryError'
import { Input } from '@/components/ui/input'
import { formatBRL } from '@/lib/format'
import {
  usePaymentSettings,
  useProtecaoFaltas,
  useUpdatePaymentSettings,
  useUpdateProtecaoFaltas,
  type PaymentSettings,
  type ProtecaoFaltasConfig,
} from './api'
import { BarraDeAcoes, CarregandoConfig, ItemResumo, LayoutConfig, LinhaAlternar, NotaConfig, OpcaoCartao, PassosConfig, ResumoConfig, SecaoConfig } from './ui'

const SINAL: { valor: ProtecaoFaltasConfig['sinalObrigatorio']; rotulo: string; ajuda: string }[] = [
  { valor: 'nao', rotulo: 'Não exigir', ajuda: 'O cliente pode escolher pagar na barbearia.' },
  { valor: 'faltosos', rotulo: 'Só de quem já faltou', ajuda: 'Quem tem faltas registradas paga online para agendar.' },
  { valor: 'todos', rotulo: 'De todos', ajuda: 'Todo agendamento online é confirmado com pagamento.' },
]

type Rascunho = Pick<ProtecaoFaltasConfig, 'sinalObrigatorio' | 'faltasParaSinal' | 'faltasParaBloqueio' | 'cancelamentoTardio'>
type RascunhoSinal = Pick<PaymentSettings, 'requireDeposit' | 'depositType' | 'depositValue'>

const inteiroEntre = (v: number | null, min: number, max: number) => v !== null && Number.isInteger(v) && v >= min && v <= max
const faltas = (n: number) => `${n} ${n === 1 ? 'falta' : 'faltas'}`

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
  const salvando = salvarProtecao.isPending || salvarPagamento.isPending

  const cfg = protecao.data
  const atual: Rascunho | null = rascunho ?? cfg ?? null
  const sinal: RascunhoSinal | null = rascunhoSinal ?? pagamento.data ?? null
  const protecaoAlterada =
    !!rascunho &&
    !!cfg &&
    (rascunho.sinalObrigatorio !== cfg.sinalObrigatorio ||
      rascunho.faltasParaSinal !== cfg.faltasParaSinal ||
      rascunho.faltasParaBloqueio !== cfg.faltasParaBloqueio ||
      rascunho.cancelamentoTardio !== cfg.cancelamentoTardio)
  const sinalAlterado =
    !!rascunhoSinal &&
    !!pagamento.data &&
    (rascunhoSinal.requireDeposit !== pagamento.data.requireDeposit ||
      (rascunhoSinal.depositType ?? 'fixed') !== (pagamento.data.depositType ?? 'fixed') ||
      Number(rascunhoSinal.depositValue) !== Number(pagamento.data.depositValue))
  const alterado = protecaoAlterada || sinalAlterado

  if (protecao.isError) return <QueryError error={protecao.error} onRetry={() => protecao.refetch()} />
  if (!cfg || !atual || !sinal) return <CarregandoConfig />

  const online = cfg.pagamentoOnlineAtivo
  const percentual = (sinal.depositType ?? 'fixed') === 'percentage'
  const valorSinal = Number(sinal.depositValue)
  const cobraSinal = online && atual.sinalObrigatorio !== 'nao'
  const erroFaltasSinal = atual.sinalObrigatorio === 'faltosos' && !inteiroEntre(atual.faltasParaSinal, 1, 10) ? 'Use de 1 a 10 faltas.' : null
  const erroBloqueio = atual.faltasParaBloqueio !== null && !inteiroEntre(atual.faltasParaBloqueio, 1, 20) ? 'Use de 1 a 20 faltas.' : null
  const erroValor =
    cobraSinal && sinal.requireDeposit && (sinal.depositValue.trim() === '' || Number.isNaN(valorSinal) || valorSinal <= 0 || (percentual && valorSinal > 100))
      ? percentual
        ? 'Informe uma porcentagem entre 1 e 100.'
        : 'Informe um valor maior que zero.'
      : null
  const valido = !erroFaltasSinal && !erroBloqueio && !erroValor

  function set(patch: Partial<Rascunho>) {
    setRascunho({ ...(atual as Rascunho), ...patch })
  }
  function setSinal(patch: Partial<RascunhoSinal>) {
    setRascunhoSinal({ ...(sinal as RascunhoSinal), ...patch })
  }
  function descartar() {
    setRascunho(null)
    setRascunhoSinal(null)
  }

  async function onSalvar() {
    if (!alterado || !valido || salvando) return
    try {
      if (rascunhoSinal && sinalAlterado) {
        await salvarPagamento.mutateAsync({
          requireDeposit: rascunhoSinal.requireDeposit,
          depositType: rascunhoSinal.depositType ?? 'fixed',
          depositValue: rascunhoSinal.depositValue,
        })
        setRascunhoSinal(null)
      }
      if (rascunho && protecaoAlterada) {
        await salvarProtecao.mutateAsync(rascunho)
        setRascunho(null)
      }
      toast.success('Proteção contra faltas salva')
    } catch {
      // A mensagem do 422 vem do handler global; volta ao que o servidor confirmou.
      descartar()
    }
  }

  const resumoSinal =
    !online || atual.sinalObrigatorio === 'nao'
      ? 'Não exigido'
      : atual.sinalObrigatorio === 'todos'
        ? 'De todos os clientes'
        : `Só de quem tem ${inteiroEntre(atual.faltasParaSinal, 1, 10) ? faltas(atual.faltasParaSinal) : '…'} ou mais`
  const resumoValor = !cobraSinal
    ? '—'
    : !sinal.requireDeposit
      ? 'Valor total do serviço'
      : erroValor
        ? '…'
        : percentual
          ? `${valorSinal}% do serviço`
          : formatBRL(valorSinal)

  return (
    <div>
      <LayoutConfig
        resumo={
          <>
            <ResumoConfig icone={ShieldCheck} titulo="Resumo da proteção" descricao="O que vale hoje para quem agenda pelo site.">
              <ItemResumo icone={Wallet} rotulo="Sinal para agendar" valor={resumoSinal} />
              <ItemResumo icone={BadgeDollarSign} rotulo="Valor cobrado no agendamento" valor={resumoValor} />
              <ItemResumo
                icone={CalendarX2}
                rotulo="Cancelamento depois do prazo"
                valor={atual.cancelamentoTardio === 'bloquear' ? 'Não permitido' : 'Permitido, sinal retido'}
                detalhe={cfg.cancellationLimitHours > 0 ? `Prazo: até ${cfg.cancellationLimitHours}h antes` : 'Sem prazo definido'}
              />
              <ItemResumo
                icone={Ban}
                rotulo="Bloqueio automático"
                valor={atual.faltasParaBloqueio === null ? 'Desligado' : erroBloqueio ? '…' : `Com ${faltas(atual.faltasParaBloqueio)}`}
              />
            </ResumoConfig>
            <PassosConfig
              icone={Lightbulb}
              titulo="Como isso funciona na prática?"
              passos={[
                { titulo: 'A equipe marca a falta', texto: 'Na agenda, “Não compareceu” soma uma falta na ficha do cliente.' },
                { titulo: 'As regras passam a valer', texto: 'Sinal e bloqueio contam a partir do próximo agendamento online.' },
                { titulo: 'Você decide as exceções', texto: 'Na ficha do cliente dá para desbloquear e corrigir faltas marcadas por engano.' },
              ]}
            />
          </>
        }
      >
        <SecaoConfig
          id="protecao-sinal"
          icone={Wallet}
          titulo="Sinal para agendar online"
          descricao="Com sinal, o horário só é confirmado com pagamento por PIX ou cartão. A equipe continua encaixando no balcão."
        >
          {!online && (
            <div role="status" className="mb-3 rounded-lg border border-gold/40 bg-gold/5 p-3 text-[12.5px]">
              Para exigir sinal, ligue o pagamento online em <b>Integrações</b>.
            </div>
          )}
          <div className="grid gap-2.5 sm:grid-cols-3" role="radiogroup" aria-label="Quem paga sinal">
            {SINAL.map((o) => (
              <OpcaoCartao
                key={o.valor}
                ativo={atual.sinalObrigatorio === o.valor}
                disabled={(!online && o.valor !== 'nao') || salvando}
                onClick={() => set({ sinalObrigatorio: o.valor })}
                titulo={o.rotulo}
                texto={o.ajuda}
              />
            ))}
          </div>
          {atual.sinalObrigatorio === 'faltosos' && (
            <div className="mt-3">
              <label className="flex flex-wrap items-center gap-2 text-[12.5px]">
                Exigir sinal a partir de
                <Input
                  type="number"
                  inputMode="numeric"
                  min={1}
                  max={10}
                  aria-label="Faltas para exigir sinal"
                  aria-invalid={!!erroFaltasSinal || undefined}
                  value={Number.isNaN(atual.faltasParaSinal) ? '' : atual.faltasParaSinal}
                  onChange={(e) => set({ faltasParaSinal: e.target.value === '' ? Number.NaN : Number(e.target.value) })}
                  disabled={salvando}
                  className="h-9 w-18"
                />
                falta(s)
              </label>
              {erroFaltasSinal && (
                <p role="alert" className="mt-1 text-[12px] text-red-soft">
                  {erroFaltasSinal}
                </p>
              )}
            </div>
          )}

          {cobraSinal && (
            <div className="mt-4 space-y-3 border-t border-border pt-4">
              <LinhaAlternar
                id="so-sinal"
                icone={BadgeDollarSign}
                titulo="Cobrar só uma parte (sinal) em vez do valor total"
                texto="Desligado, o cliente paga o serviço inteiro ao agendar."
                checked={sinal.requireDeposit}
                onCheckedChange={(v) => setSinal({ requireDeposit: v })}
                disabled={salvando}
              />
              {sinal.requireDeposit && (
                <div className="rounded-xl border border-border bg-surface-1/50 p-3.5">
                  <div className="text-[12.5px] font-semibold text-ink">Valor do sinal</div>
                  <div className="mt-2 flex flex-wrap items-center gap-2 text-[12.5px]">
                    <select
                      aria-label="Tipo do sinal"
                      value={sinal.depositType ?? 'fixed'}
                      onChange={(e) => setSinal({ depositType: e.target.value as 'fixed' | 'percentage' })}
                      disabled={salvando}
                      className="h-9 rounded-lg border border-border bg-surface-3 px-2.5 outline-none focus:border-gold"
                    >
                      <option value="fixed">Valor fixo (R$)</option>
                      <option value="percentage">Porcentagem (%)</option>
                    </select>
                    <div className="relative">
                      <span className="pointer-events-none absolute top-1/2 left-2.5 -translate-y-1/2 text-muted-2">{percentual ? '%' : 'R$'}</span>
                      <Input
                        type="number"
                        inputMode="decimal"
                        min={0}
                        max={percentual ? 100 : undefined}
                        step={percentual ? 1 : 0.01}
                        aria-label="Valor do sinal"
                        aria-invalid={!!erroValor || undefined}
                        value={sinal.depositValue}
                        onChange={(e) => setSinal({ depositValue: e.target.value })}
                        disabled={salvando}
                        className="h-9 w-30 pl-8"
                      />
                    </div>
                  </div>
                  {erroValor && (
                    <p role="alert" className="mt-1.5 text-[12px] text-red-soft">
                      {erroValor}
                    </p>
                  )}
                </div>
              )}
            </div>
          )}
        </SecaoConfig>

        <SecaoConfig
          id="protecao-cancelamento"
          icone={AlarmClock}
          titulo="Cancelamento em cima da hora"
          descricao="O que acontece quando o cliente tenta cancelar depois do prazo."
        >
          <NotaConfig tom="info" titulo={cfg.cancellationLimitHours > 0 ? `Prazo atual: até ${cfg.cancellationLimitHours}h antes` : 'Sem prazo definido'}>
            {cfg.cancellationLimitHours > 0
              ? 'Antes disso o cliente cancela normalmente. O prazo é ajustado em Regras de agendamento.'
              : 'O cliente cancela até a hora do atendimento. Defina um prazo em Regras de agendamento.'}
          </NotaConfig>
          <div className="mt-3 grid gap-2.5 sm:grid-cols-2" role="radiogroup" aria-label="Depois do prazo">
            <OpcaoCartao
              ativo={atual.cancelamentoTardio === 'bloquear'}
              onClick={() => set({ cancelamentoTardio: 'bloquear' })}
              disabled={salvando}
              titulo="Não permitir"
              texto="Depois do prazo, só a barbearia cancela."
            />
            <OpcaoCartao
              ativo={atual.cancelamentoTardio === 'reter_sinal'}
              onClick={() => set({ cancelamentoTardio: 'reter_sinal' })}
              disabled={salvando}
              titulo="Permitir e reter o sinal"
              texto="O cliente cancela, mas o valor pago não é devolvido (taxa de cancelamento)."
            />
          </div>
        </SecaoConfig>

        <SecaoConfig
          id="protecao-bloqueio"
          icone={UserX}
          titulo="Bloqueio automático"
          descricao="Quem atingir o limite de faltas não agenda mais online. Você desbloqueia na ficha do cliente."
        >
          <LinhaAlternar
            icone={Ban}
            titulo="Bloquear automaticamente"
            texto="Ao chegar no número de faltas, o cliente só agenda falando com a barbearia."
            checked={atual.faltasParaBloqueio !== null}
            onCheckedChange={(v) => set({ faltasParaBloqueio: v ? (cfg.faltasParaBloqueio ?? 3) : null })}
            disabled={salvando}
          />
          {atual.faltasParaBloqueio !== null && (
            <div className="mt-3">
              <label className="flex flex-wrap items-center gap-2 text-[12.5px]">
                Bloquear com
                <Input
                  type="number"
                  inputMode="numeric"
                  min={1}
                  max={20}
                  aria-label="Faltas para bloquear"
                  aria-invalid={!!erroBloqueio || undefined}
                  value={Number.isNaN(atual.faltasParaBloqueio) ? '' : atual.faltasParaBloqueio}
                  onChange={(e) => set({ faltasParaBloqueio: e.target.value === '' ? Number.NaN : Number(e.target.value) })}
                  disabled={salvando}
                  className="h-9 w-18"
                />
                falta(s)
              </label>
              {erroBloqueio && (
                <p role="alert" className="mt-1 text-[12px] text-red-soft">
                  {erroBloqueio}
                </p>
              )}
            </div>
          )}
        </SecaoConfig>
      </LayoutConfig>

      <BarraDeAcoes
        alterado={alterado}
        salvando={salvando}
        onSalvar={onSalvar}
        onCancelar={descartar}
        podeSalvar={alterado && valido}
        rotuloSalvar="Salvar políticas"
      />
      <AvisoAlteracoesNaoSalvas
        ativo={alterado}
        mensagem="Você alterou a proteção contra faltas e ainda não salvou. Se sair agora, as alterações serão perdidas."
      />
    </div>
  )
}
