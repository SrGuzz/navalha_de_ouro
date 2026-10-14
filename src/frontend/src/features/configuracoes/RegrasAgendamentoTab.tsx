import { useState } from 'react'
import { toast } from 'sonner'
import {
  CalendarClock,
  CalendarRange,
  CalendarX2,
  ClipboardList,
  Clock,
  Hourglass,
  MessageCircle,
  RefreshCw,
  ShieldCheck,
  Smartphone,
  Users,
} from 'lucide-react'
import { AvisoAlteracoesNaoSalvas } from '@/components/shared/AvisoAlteracoesNaoSalvas'
import { QueryError } from '@/components/shared/QueryError'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { formatarMinutos } from '@/lib/expediente'
import { useAppointmentSettings, useBarbearia, useUpdateAppointmentSettings, type AppointmentSettings } from './api'
import { BarraDeAcoes, CarregandoConfig, EscolhaConfig, ItemResumo, LayoutConfig, LinhaAlternar, NotaConfig, ResumoConfig, SecaoConfig } from './ui'

const SLOTS = [15, 20, 30, 45, 60]
const ANTECEDENCIAS = [0, 30, 60, 120] // minutos
const CANCELAMENTOS = [1, 2, 4, 24] // horas
// Antecedência do lembrete pelo WhatsApp (minutos), as mesmas do backend (ReminderSchedule::ANTECEDENCIAS_MIN).
const LEMBRETES = [30, 60, 120, 180, 360, 720, 1440, 2880]
const JANELA_MIN = 1
const JANELA_MAX = 365

function rotuloMin(min: number): string {
  if (min === 0) return 'Sem mínimo'
  if (min < 60) return `${min} min`
  return `${min / 60}h`
}

/** "30 min antes", "2h antes", "1 dia antes". */
function rotuloLembrete(min: number): string {
  if (min >= 1440) return min === 1440 ? '1 dia antes' : `${min / 1440} dias antes`
  return `${rotuloMin(min)} antes`
}

const CAMPOS: (keyof AppointmentSettings)[] = [
  'slotMinutes',
  'minAdvanceMinutes',
  'maxAdvanceDays',
  'allowCancellation',
  'cancellationLimitHours',
  'reminderLeadMinutes',
  'allowReschedule',
  'allowNoPreference',
  'requireVerifiedPhone',
]

const permitido = (v: boolean) => (v ? 'Permitido' : 'Não permitido')

/**
 * Regras que valem para o agendamento pelo site: intervalo e janela dos
 * horários, cancelamento/remarcação e exigências. Rascunho local salvo de uma
 * vez; o resumo ao lado mostra o efeito antes de salvar.
 */
export function RegrasAgendamentoTab() {
  const { data, isLoading, isError, error, refetch } = useAppointmentSettings()
  const { data: barbearia } = useBarbearia()
  const salvar = useUpdateAppointmentSettings()

  // Rascunho local: espelha o servidor até o usuário mexer.
  const [rascunho, setRascunho] = useState<AppointmentSettings | null>(null)
  const atual = rascunho ?? data ?? null
  const alterado = !!rascunho && !!data && CAMPOS.some((c) => rascunho[c] !== data[c])
  const janelaValida = !!atual && Number.isInteger(atual.maxAdvanceDays) && atual.maxAdvanceDays >= JANELA_MIN && atual.maxAdvanceDays <= JANELA_MAX

  if (isError) return <QueryError error={error} onRetry={() => refetch()} />
  if (isLoading || !atual) return <CarregandoConfig />

  function set(patch: Partial<AppointmentSettings>) {
    setRascunho({ ...(atual as AppointmentSettings), ...patch })
  }

  function onSalvar() {
    if (!alterado || !janelaValida || salvar.isPending) return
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

  // Exemplo do efeito: quantos horários o primeiro dia aberto oferece.
  const diaAberto = barbearia?.horarios?.find((h) => h.aberto && h.fimMin > h.inicioMin)
  const horariosNoDia = diaAberto ? Math.floor((diaAberto.fimMin - diaAberto.inicioMin) / atual.slotMinutes) : null
  const desabilitado = salvar.isPending

  return (
    <div>
      <LayoutConfig
        resumo={
          <>
            <ResumoConfig icone={ClipboardList} titulo="Resumo das regras" descricao="Como o agendamento online vai funcionar.">
              <ItemResumo icone={Clock} rotulo="Intervalo entre horários" valor={`${atual.slotMinutes} min`} />
              <ItemResumo icone={Hourglass} rotulo="Antecedência mínima" valor={rotuloMin(atual.minAdvanceMinutes)} />
              <ItemResumo
                icone={CalendarRange}
                rotulo="Janela de agendamento"
                valor={janelaValida ? `Até ${atual.maxAdvanceDays} ${atual.maxAdvanceDays === 1 ? 'dia' : 'dias'}` : '—'}
              />
              <ItemResumo
                icone={CalendarX2}
                rotulo="Cancelamento pelo cliente"
                valor={atual.allowCancellation ? `Até ${atual.cancellationLimitHours}h antes` : 'Não permitido'}
              />
              <ItemResumo icone={MessageCircle} rotulo="Lembrete pelo WhatsApp" valor={rotuloLembrete(atual.reminderLeadMinutes)} />
              <ItemResumo icone={RefreshCw} rotulo="Remarcação pelo cliente" valor={permitido(atual.allowReschedule)} />
              <ItemResumo icone={Users} rotulo="Sem preferência de profissional" valor={permitido(atual.allowNoPreference)} />
              <ItemResumo icone={Smartphone} rotulo="Telefone verificado" valor={atual.requireVerifiedPhone ? 'Exigido' : 'Não exigido'} />
            </ResumoConfig>
            <NotaConfig tom="importante" titulo="Impacto no agendamento">
              {diaAberto && horariosNoDia !== null ? (
                <>
                  Com horários de {atual.slotMinutes} em {atual.slotMinutes} min, um dia das {formatarMinutos(diaAberto.inicioMin)} às{' '}
                  {formatarMinutos(diaAberto.fimMin)} oferece até {horariosNoDia} horários por profissional.{' '}
                </>
              ) : (
                <>O intervalo define de quanto em quanto tempo os horários aparecem para o cliente. </>
              )}
              As regras valem para novos agendamentos; os já marcados não mudam.
            </NotaConfig>
          </>
        }
      >
        <SecaoConfig
          id="regras-disponibilidade"
          icone={CalendarClock}
          titulo="Disponibilidade"
          descricao="Quando e com que antecedência os horários ficam disponíveis no site."
        >
          <div className="space-y-5">
            <div>
              <div className="text-[13px] font-semibold text-ink">Intervalo entre horários</div>
              <p className="mt-0.5 mb-2.5 text-[12px] text-muted-foreground">De quanto em quanto tempo os horários são oferecidos.</p>
              <EscolhaConfig
                rotulo="Intervalo entre horários"
                opcoes={SLOTS.map((v) => ({ valor: v, rotulo: `${v} min` }))}
                valor={atual.slotMinutes}
                onChange={(v) => set({ slotMinutes: v })}
                disabled={desabilitado}
              />
            </div>
            <div>
              <div className="text-[13px] font-semibold text-ink">Antecedência mínima</div>
              <p className="mt-0.5 mb-2.5 text-[12px] text-muted-foreground">Quanto tempo antes do horário o cliente ainda pode marcar.</p>
              <EscolhaConfig
                rotulo="Antecedência mínima"
                opcoes={ANTECEDENCIAS.map((v) => ({ valor: v, rotulo: rotuloMin(v) }))}
                valor={atual.minAdvanceMinutes}
                onChange={(v) => set({ minAdvanceMinutes: v })}
                disabled={desabilitado}
              />
            </div>
            <div>
              <Label htmlFor="max-advance" className="text-[13px] font-semibold text-ink">
                Janela de agendamento (dias)
              </Label>
              <p className="mt-0.5 mb-2.5 text-[12px] text-muted-foreground">Com quantos dias de antecedência, no máximo, é possível marcar.</p>
              <div className="flex items-center gap-2">
                <Input
                  id="max-advance"
                  type="number"
                  inputMode="numeric"
                  min={JANELA_MIN}
                  max={JANELA_MAX}
                  className="max-w-28"
                  value={Number.isNaN(atual.maxAdvanceDays) ? '' : atual.maxAdvanceDays}
                  aria-invalid={!janelaValida || undefined}
                  aria-describedby={!janelaValida ? 'max-advance-erro' : undefined}
                  disabled={desabilitado}
                  onChange={(e) => set({ maxAdvanceDays: e.target.value === '' ? Number.NaN : Number(e.target.value) })}
                />
                <span className="text-[12.5px] text-muted-foreground">dias</span>
              </div>
              {!janelaValida && (
                <p id="max-advance-erro" role="alert" className="mt-1.5 text-[12px] text-red-soft">
                  Use de {JANELA_MIN} a {JANELA_MAX} dias.
                </p>
              )}
            </div>
          </div>
        </SecaoConfig>

        <SecaoConfig
          id="regras-cancelamento"
          icone={CalendarX2}
          titulo="Cancelamentos e remarcações"
          descricao="O que o cliente pode fazer sozinho pela área dele."
        >
          <div className="space-y-3">
            <LinhaAlternar
              icone={CalendarX2}
              titulo="Permitir que o cliente cancele"
              ariaLabel="Permitir cancelamento"
              texto="Cancelando dentro do prazo, o valor pago volta como crédito integral."
              checked={atual.allowCancellation}
              onCheckedChange={(v) => set({ allowCancellation: v })}
              disabled={desabilitado}
            />
            {atual.allowCancellation && (
              <div className="rounded-xl border border-border bg-surface-1/50 p-3.5">
                <div className="text-[12.5px] font-semibold text-ink">Prazo para cancelar com crédito integral</div>
                <p className="mt-0.5 mb-2.5 text-[11.5px] text-muted-foreground">Até quantas horas antes do horário.</p>
                <EscolhaConfig
                  rotulo="Prazo de cancelamento"
                  opcoes={CANCELAMENTOS.map((v) => ({ valor: v, rotulo: `${v}h antes` }))}
                  valor={atual.cancellationLimitHours}
                  onChange={(v) => set({ cancellationLimitHours: v })}
                  disabled={desabilitado}
                />
              </div>
            )}
            <LinhaAlternar
              icone={RefreshCw}
              titulo="Permitir remarcação pelo cliente"
              ariaLabel="Permitir remarcação"
              texto="O cliente troca o dia ou o horário sem precisar cancelar."
              checked={atual.allowReschedule}
              onCheckedChange={(v) => set({ allowReschedule: v })}
              disabled={desabilitado}
            />
          </div>
        </SecaoConfig>

        <SecaoConfig
          id="regras-lembrete"
          icone={MessageCircle}
          titulo="Lembrete pelo WhatsApp"
          descricao="Quanto tempo antes do horário o cliente recebe o lembrete."
        >
          <EscolhaConfig
            rotulo="Antecedência do lembrete"
            opcoes={LEMBRETES.map((v) => ({ valor: v, rotulo: rotuloLembrete(v) }))}
            valor={atual.reminderLeadMinutes}
            onChange={(v) => set({ reminderLeadMinutes: v })}
            disabled={desabilitado}
          />
          <p className="mt-3 text-[12px] leading-relaxed text-muted-foreground">
            O cliente recebe uma mensagem por horário: este lembrete. Horário marcado em cima da hora recebe o lembrete na
            hora. Se a barbearia cancelar, ele recebe também o aviso de cancelamento; quando ele mesmo cancela pelo site, não.
          </p>
        </SecaoConfig>

        <SecaoConfig
          id="regras-preferencias"
          icone={ShieldCheck}
          titulo="Preferências e segurança"
          descricao="Como o cliente escolhe o profissional e o que é exigido para marcar."
        >
          <div className="space-y-3">
            <LinhaAlternar
              icone={Users}
              titulo="Permitir agendar “sem preferência” de profissional"
              ariaLabel="Permitir sem preferência"
              texto="O sistema escolhe um profissional livre no horário escolhido."
              checked={atual.allowNoPreference}
              onCheckedChange={(v) => set({ allowNoPreference: v })}
              disabled={desabilitado}
            />
            <LinhaAlternar
              icone={Smartphone}
              titulo="Exigir telefone verificado para agendar online"
              ariaLabel="Exigir telefone verificado"
              texto="Evita reservas falsas: o cliente confirma o número antes de marcar."
              checked={atual.requireVerifiedPhone}
              onCheckedChange={(v) => set({ requireVerifiedPhone: v })}
              disabled={desabilitado}
            />
          </div>
        </SecaoConfig>
      </LayoutConfig>

      <BarraDeAcoes
        alterado={alterado}
        salvando={salvar.isPending}
        onSalvar={onSalvar}
        onCancelar={() => setRascunho(null)}
        podeSalvar={alterado && janelaValida}
        rotuloSalvar="Salvar regras"
      />
      <AvisoAlteracoesNaoSalvas
        ativo={alterado}
        mensagem="Você alterou as regras de agendamento e ainda não salvou. Se sair agora, as alterações serão perdidas."
      />
    </div>
  )
}
