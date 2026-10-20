import { useCallback, useEffect, useRef } from 'react'
import { useForm, Controller } from 'react-hook-form'
import { zodResolver } from '@hookform/resolvers/zod'
import { z } from 'zod'
import { format } from 'date-fns'
import { toast } from 'sonner'
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Button } from '@/components/ui/button'
import { Label } from '@/components/ui/label'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Combobox } from '@/components/ui/combobox'
import { MultiSelect } from '@/components/ui/multi-select'
import { DatePicker } from '@/components/ui/date-picker'
import { useClientes } from '@/features/clientes/api'
import { useBarbeiros, useServicos } from '@/features/catalogo/api'
import { useBarbearia } from '@/features/configuracoes/api'
import { calcularSlots } from '@/features/booking/availability'
import { useCreatePixPayment, useMetodosPagamento } from '@/features/booking/payment-api'
import { MAX_ADICIONAIS, montarSelecao } from '@/features/booking/selecao'
import { formatBRL } from '@/lib/format'
import { useAgendamentos, useCreateAgendamento, useDisponibilidade } from './api'
import { horaParaMinutos } from './constants'
import { mensagemErro } from '@/lib/http'
import { diaDaSemanaISO, janelaDoDia, slotsDaJanela, minutosAgora, DIAS_LONGOS } from '@/lib/expediente'
import { cn } from '@/lib/utils'
import { useMembershipBenefit } from '@/features/assinaturas/api'
import { useAuthStore } from '@/store/auth-store'

const schema = z.object({
  clienteId: z.string().min(1, 'Selecione um cliente'),
  servicoId: z.string().min(1, 'Selecione um serviço'),
  adicionais: z.array(z.string()).max(MAX_ADICIONAIS, `Escolha até ${MAX_ADICIONAIS} serviços adicionais`),
  barbeiroId: z.string().min(1, 'Selecione um barbeiro'),
  data: z.string().min(1),
  horario: z.string().min(1, 'Selecione um horário'),
  formaPagamento: z.enum(['antecipado', 'local', 'plano']),
})

type FormValues = z.infer<typeof schema>

export function NewAppointmentDialog({
  open,
  onOpenChange,
  dataInicial,
}: {
  open: boolean
  onOpenChange: (v: boolean) => void
  dataInicial?: string
}) {
  const { data: clientes = [] } = useClientes()
  const { data: servicos = [] } = useServicos()
  const { data: todosBarbeiros = [], isLoading: carregandoBarbeiros } = useBarbeiros()
  const admin = useAuthStore((s) => s.admin)
  const apenasProprio = admin?.perfil === 'barbeiro'
  const meuBarbeiroId = admin?.barbeiroId ?? ''
  const barbeiros = apenasProprio ? todosBarbeiros.filter((b) => b.id === meuBarbeiroId && b.ativo) : todosBarbeiros
  const vinculoValido = !apenasProprio || barbeiros.length > 0
  const { data: barbearia } = useBarbearia()
  const criar = useCreateAgendamento()
  const criarPix = useCreatePixPayment()

  // "Hoje" no horário local — toISOString jogaria para o dia seguinte à noite
  // (UTC-3). Datas anteriores a hoje ficam bloqueadas no calendário.
  const inicioDeHoje = new Date()
  inicioDeHoje.setHours(0, 0, 0, 0)
  const hojeISO = format(inicioDeHoje, 'yyyy-MM-dd')
  // Se a agenda estava aberta num dia que já passou, o novo agendamento não
  // herda essa data — parte de hoje.
  const dataPadrao = dataInicial && dataInicial >= hojeISO ? dataInicial : hojeISO

  const {
    control,
    handleSubmit,
    reset,
    setValue,
    setError,
    watch,
    formState: { errors },
  } = useForm<FormValues>({
    resolver: zodResolver(schema),
    defaultValues: {
      data: dataPadrao,
      adicionais: [],
      formaPagamento: 'antecipado',
      barbeiroId: apenasProprio ? meuBarbeiroId : undefined,
    },
  })

  // Ao abrir, sincroniza a data com o dia que está sendo visto na agenda, para
  // que o novo agendamento apareça onde o usuário está olhando.
  useEffect(() => {
    if (open) {
      setValue('data', dataPadrao)
      if (apenasProprio) setValue('barbeiroId', meuBarbeiroId)
    }
  }, [open, dataPadrao, setValue, apenasProprio, meuBarbeiroId])

  const formaPagamento = watch('formaPagamento')
  const escolhaPagamentoExplicita = useRef(false)
  const dataSelecionada = watch('data')
  const barbeiroId = watch('barbeiroId')
  const clienteId = watch('clienteId')
  const servicoId = watch('servicoId')
  const horarioSelecionado = watch('horario')
  const adicionais = watch('adicionais')
  const selecao = montarSelecao(servicos, servicoId, adicionais ?? [])
  const beneficio = useMembershipBenefit(
    servicoId,
    dataSelecionada,
    clienteId,
    horarioSelecionado ? horaParaMinutos(horarioSelecionado) : undefined,
    barbeiroId,
    selecao.duracaoMin || undefined,
    undefined,
    selecao.adicionaisIds,
  )
  const planoDisponivel = !!beneficio.data?.canUse && !beneficio.isFetching && !beneficio.isError
  // Extras que o plano não cobre (ou sem saldo) ficam para pagar na barbearia.
  const extrasAPagar = selecao.extras.filter(
    (s) => !beneficio.data?.adicionais?.some((a) => a.servicoId === s.id && a.coberto),
  )

  const { data: metodos } = useMetodosPagamento(servicoId || undefined, selecao.adicionaisIds)
  const pixDisponivel = metodos?.pix === true
  useEffect(() => {
    if (metodos && !pixDisponivel && formaPagamento === 'antecipado') setValue('formaPagamento', 'local')
  }, [metodos, pixDisponivel, formaPagamento, setValue])

  // Uma cobertura perdida exige nova escolha expressa; nunca vira cobrança.
  useEffect(() => {
    if (planoDisponivel && !escolhaPagamentoExplicita.current) {
      setValue('formaPagamento', 'plano')
    }
  }, [planoDisponivel, setValue])

  useEffect(() => {
    if (!open) escolhaPagamentoExplicita.current = false
  }, [open])

  // Só oferece horários que a API aceitaria: interseção entre funcionamento da
  // barbearia e escala do barbeiro, já descontando a duração do serviço.
  const barbeiroSelecionado = barbeiros.find((b) => b.id === barbeiroId)
  const servicoSelecionado = servicos.find((s) => s.id === servicoId)
  const diaSemana = dataSelecionada ? diaDaSemanaISO(dataSelecionada) : null
  const janela = diaSemana === null ? null : janelaDoDia(diaSemana, barbearia, barbeiroSelecionado)
  const duracaoAtual = selecao.duracaoMin || servicoSelecionado?.duracaoMin || 30
  // Se o dia escolhido é hoje, corta os horários que já passaram.
  const ehHoje = dataSelecionada === hojeISO

  // Horários do dia já ocupados pelo barbeiro não podem ser oferecidos — antes
  // apareciam livres e só davam erro no envio. calcularSlots aplica a mesma
  // regra de conflito do backend; aqui mantemos apenas os livres.
  const { data: agendamentosDoDia = [] } = useAgendamentos(dataSelecionada)
  const slotsInfo = calcularSlots(barbeiroId, agendamentosDoDia, janela, duracaoAtual, ehHoje ? minutosAgora() : 0)
  // A grade sai do expediente; o servidor confirma o que está livre de fato
  // (folgas, férias, feriados e intervalo do profissional entram só lá).
  const { data: disponibilidade } = useDisponibilidade(barbeiroId || undefined, dataSelecionada, duracaoAtual)
  const livresNoServidor = Array.isArray(disponibilidade?.slots)
    ? new Set(disponibilidade.slots.map((s) => s.hora))
    : null
  const livresNoExpediente = slotsInfo.filter((s) => !s.ocupado).map((s) => s.hora)
  const slots = livresNoServidor ? livresNoExpediente.filter((h) => livresNoServidor.has(h)) : livresNoExpediente

  // O calendário bloqueia o dia pela mesma regra que a API aplica: fechado na
  // barbearia, ou fora da escala do barbeiro escolhido. Hoje também é bloqueado
  // quando o expediente já encerrou (nenhum horário futuro cabe mais).
  const diaBloqueado = useCallback(
    (data: Date) => {
      const janelaDia = janelaDoDia(data.getDay(), barbearia, barbeiroSelecionado)
      if (!janelaDia) return true
      const agora = new Date()
      const dataEhHoje =
        data.getFullYear() === agora.getFullYear() &&
        data.getMonth() === agora.getMonth() &&
        data.getDate() === agora.getDate()
      return dataEhHoje && slotsDaJanela(janelaDia, duracaoAtual, 30, minutosAgora(agora)).length === 0
    },
    [barbearia, barbeiroSelecionado, duracaoAtual],
  )
  // Além disso, datas que já passaram nunca são selecionáveis.
  const diasIndisponiveis = [diaBloqueado, { before: inicioDeHoje }]

  const diasFechados = (barbearia?.horarios ?? [])
    .map((h, dia) => (h.aberto ? null : DIAS_LONGOS[dia]))
    .filter(Boolean)
    .join(' e ')

  const legendaCalendario = !barbearia
    ? undefined
    : barbeiroSelecionado
      ? `Riscados: a barbearia não abre${diasFechados ? ` (${diasFechados})` : ''} ou ${barbeiroSelecionado.nome} não atende — escala ${barbeiroSelecionado.horario}.`
      : diasFechados
        ? `Riscados: a barbearia não abre ${diasFechados}. Escolha o barbeiro para ver também a escala dele.`
        : undefined

  let motivoIndisponivel: string | null = null
  if (barbearia && diaSemana !== null) {
    if (!barbearia.horarios?.[diaSemana]?.aberto) {
      motivoIndisponivel = `A barbearia não abre neste dia (${DIAS_LONGOS[diaSemana]}).`
    } else if (barbeiroSelecionado && !janela) {
      motivoIndisponivel = `${barbeiroSelecionado.nome} não trabalha neste dia. Escala: ${barbeiroSelecionado.horario}.`
    } else if (ehHoje && janela && slotsInfo.length === 0) {
      motivoIndisponivel = 'O expediente de hoje já encerrou. Escolha outro dia.'
    } else if (janela && livresNoExpediente.length > 0 && slots.length === 0) {
      motivoIndisponivel = `${barbeiroSelecionado?.nome ?? 'O profissional'} está de folga, férias ou bloqueado neste dia. Escolha outro dia.`
    } else if (janela && slotsInfo.length > 0 && slots.length === 0) {
      motivoIndisponivel = 'Todos os horários deste dia já estão ocupados. Escolha outro dia.'
    }
  }

  // Trocar de dia/barbeiro pode invalidar o horário já escolhido.
  useEffect(() => {
    if (horarioSelecionado && !slots.includes(horarioSelecionado)) setValue('horario', '')
  }, [horarioSelecionado, slots, setValue])

  function onSubmit(values: FormValues) {
    if (apenasProprio && (!vinculoValido || values.barbeiroId !== meuBarbeiroId)) {
      setError('barbeiroId', {
        type: 'validate',
        message: 'Selecione seu profissional vinculado para criar o agendamento.',
      })
      return
    }
    if (values.formaPagamento === 'plano' && !planoDisponivel) return
    const cliente = clientes.find((c) => c.id === values.clienteId)
    const servico = servicos.find((s) => s.id === values.servicoId)
    if (!cliente || !servico) return
    criar.mutate(
      {
        clienteId: cliente.id,
        clienteNome: cliente.nome,
        servicoId: servico.id,
        servicoNome: selecao.nome || servico.nome,
        servicosAdicionais: selecao.adicionaisIds,
        barbeiroId: values.barbeiroId,
        data: values.data,
        inicioMin: horaParaMinutos(values.horario),
        duracaoMin: selecao.duracaoMin || servico.duracaoMin,
        status: 'agendado',
        // Sem enviar a forma, o backend tratava como agendado normal e disparava
        // a confirmação — mesmo sem pagamento. Com "antecipado", ele suprime a
        // confirmação e o horário fica aguardando o pagamento online.
        formaPagamento: values.formaPagamento,
        // O front nunca marca "pago": o backend confirma via webhook do provedor.
        pago: false,
        // Somente formaPagamento="plano" pode consumir benefício; o backend
        // deriva e valida assinante/pago, sem confiar neste formulário.
        assinante: false,
      },
      {
        onSuccess: (agendamento) => {
          // "Pagar na hora": cobrança na comanda, nada de PIX online.
          if (values.formaPagamento !== 'antecipado') {
            toast.success('Agendamento criado')
            reset()
            onOpenChange(false)
            return
          }

          // "Link de pagamento antecipado": cria a cobrança PIX. É isso que
          // dispara o envio das instruções de pagamento ao cliente por WhatsApp
          // (evento PaymentCreated) — antes nada era enviado.
          criarPix.mutate(agendamento.id, {
            onSuccess: () => {
              toast.success('Agendamento criado — cobrança PIX enviada ao cliente por WhatsApp')
              reset()
              onOpenChange(false)
            },
            onError: (err) => {
              // Ex.: cliente sem CPF (422), recebimento não configurado (503) ou
              // falha do provedor. O backend libera o horário quando a cobrança
              // não gera — então o agendamento não fica "preso" sem pagamento.
              toast.error(mensagemErro(err))
              reset()
              onOpenChange(false)
            },
          })
        },
      },
    )
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[88vh] overflow-y-auto sm:max-w-[460px]">
        <DialogHeader>
          <DialogTitle className="font-display text-lg">Novo agendamento</DialogTitle>
        </DialogHeader>
        <form onSubmit={handleSubmit(onSubmit)} className="flex flex-col gap-3.5">
          <div>
            <Label className="mb-1.5 text-xs font-semibold">Cliente</Label>
            <Controller
              control={control}
              name="clienteId"
              render={({ field }) => (
                <Combobox
                  options={clientes.map((c) => ({
                    value: c.id,
                    label: c.nome,
                    keywords: c.telefone ?? undefined,
                  }))}
                  value={field.value}
                  onChange={field.onChange}
                  placeholder="Buscar por nome…"
                  searchPlaceholder="Nome ou telefone…"
                  emptyText="Nenhum cliente encontrado"
                />
              )}
            />
            {errors.clienteId && <p className="mt-1 text-xs text-red-soft">{errors.clienteId.message}</p>}
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <Label className="mb-1.5 text-xs font-semibold">Serviço ou combo</Label>
              <Controller
                control={control}
                name="servicoId"
                render={({ field }) => (
                  <Select onValueChange={field.onChange} value={field.value}>
                    <SelectTrigger className="w-full">
                      <SelectValue placeholder="Selecione" />
                    </SelectTrigger>
                    <SelectContent>
                      {servicos
                        .filter((s) => s.ativo)
                        .map((s) => (
                          <SelectItem key={s.id} value={s.id}>
                            {s.nome} — {formatBRL(Number(s.preco))}
                          </SelectItem>
                        ))}
                    </SelectContent>
                  </Select>
                )}
              />
              {errors.servicoId && <p className="mt-1 text-xs text-red-soft">{errors.servicoId.message}</p>}
            </div>
            <div>
              <Label className="mb-1.5 text-xs font-semibold">Barbeiro</Label>
              <Controller
                control={control}
                name="barbeiroId"
                render={({ field }) => (
                  <Select onValueChange={field.onChange} value={field.value} disabled={!vinculoValido}>
                    <SelectTrigger className="w-full">
                      <SelectValue placeholder="Selecione" />
                    </SelectTrigger>
                    <SelectContent>
                      {barbeiros.map((b) => (
                        <SelectItem key={b.id} value={b.id}>
                          {b.nome}
                          {beneficio.data?.professionals?.find((p) => p.barberId === b.id) &&
                            (() => {
                              const cobertura = beneficio.data.professionals.find((p) => p.barberId === b.id)!
                              return cobertura.canUse
                                ? ` — plano: ${cobertura.remaining === null ? 'ilimitado' : `${cobertura.remaining} uso(s)`}`
                                : ` — ${cobertura.message ?? 'sem cobertura do plano'}`
                            })()}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                )}
              />
              {errors.barbeiroId && <p className="mt-1 text-xs text-red-soft">{errors.barbeiroId.message}</p>}
              {!vinculoValido && !carregandoBarbeiros && (
                <p role="alert" className="mt-1 text-xs text-red-soft">
                  Seu usuário precisa estar vinculado a um profissional ativo para criar agendamentos. Peça ao
                  responsável pela barbearia para ajustar seu acesso.
                </p>
              )}
            </div>
            <div>
              <Label htmlFor="agendamento-data" className="mb-1.5 text-xs font-semibold">
                Data
              </Label>
              <Controller
                control={control}
                name="data"
                render={({ field }) => (
                  <DatePicker
                    id="agendamento-data"
                    value={field.value}
                    onChange={field.onChange}
                    disabled={diasIndisponiveis}
                    legenda={legendaCalendario}
                  />
                )}
              />
            </div>
            <div>
              <Label className="mb-1.5 text-xs font-semibold">Horário</Label>
              <Controller
                control={control}
                name="horario"
                render={({ field }) => (
                  <Select onValueChange={field.onChange} value={field.value} disabled={slots.length === 0}>
                    <SelectTrigger className="w-full">
                      <SelectValue placeholder={slots.length === 0 ? 'Indisponível' : 'Selecione'} />
                    </SelectTrigger>
                    <SelectContent>
                      {slots.map((s) => (
                        <SelectItem key={s} value={s}>
                          {s}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                )}
              />
              {errors.horario && <p className="mt-1 text-xs text-red-soft">{errors.horario.message}</p>}
            </div>
          </div>

          {motivoIndisponivel && (
            <div className="rounded-lg border border-red/30 bg-red/8 p-2.5 text-[12.5px] text-red-soft">
              {motivoIndisponivel}
            </div>
          )}
          {!motivoIndisponivel && barbeiroSelecionado && janela && (
            <p className="-mt-1 text-[11.5px] text-muted-foreground">
              {barbeiroSelecionado.nome} atende {barbeiroSelecionado.horario} — horários fora disso não aparecem.
            </p>
          )}

          {servicoSelecionado && servicoSelecionado.tipo !== 'combo' && (
            <div>
              <Label id="adicionais-label" className="mb-1.5 text-xs font-semibold">
                Mais serviços no mesmo horário
              </Label>
              <Controller
                control={control}
                name="adicionais"
                render={({ field }) => (
                  <MultiSelect
                    aria-labelledby="adicionais-label"
                    options={servicos
                      .filter((s) => s.ativo && s.tipo !== 'combo' && s.id !== servicoId)
                      .map((s) => ({
                        value: s.id,
                        label: s.nome,
                        description: `+${s.duracaoMin} min · ${formatBRL(Number(s.preco))}`,
                      }))}
                    value={(field.value ?? []).filter((id) => id !== servicoId)}
                    onChange={field.onChange}
                    placeholder="Nenhum (opcional)"
                    searchPlaceholder="Buscar serviço…"
                  />
                )}
              />
              {errors.adicionais && <p className="mt-1 text-xs text-red-soft">{errors.adicionais.message}</p>}
              {selecao.extras.length > 0 && (
                <p className="mt-1 text-[11.5px] text-muted-foreground">
                  {selecao.nome} · {selecao.duracaoMin} min · {formatBRL(selecao.preco)}
                </p>
              )}
            </div>
          )}

          <div>
            <Label className="mb-1.5 text-xs font-semibold">Pagamento</Label>
            {(beneficio.isLoading || beneficio.isFetching) && (
              <p role="status" className="mb-2 text-xs">
                Consultando cobertura deste profissional…
              </p>
            )}
            {beneficio.isError && (
              <p role="alert" className="mb-2 text-xs text-red-soft">
                Não foi possível consultar o plano.{' '}
                <button type="button" className="underline" onClick={() => beneficio.refetch()}>
                  Tentar novamente
                </button>
              </p>
            )}
            {beneficio.data?.isSubscriber && !beneficio.data.canUse && (
              <div className="mb-2.5 rounded-lg border border-border bg-surface-2 p-2.5 text-[11.5px] text-muted-foreground">
                <span className="font-semibold text-foreground">{beneficio.data.planName}:</span>{' '}
                {beneficio.data.message}
              </div>
            )}
            {formaPagamento === 'plano' && !planoDisponivel && (
              <p role="alert" className="mb-2 text-xs text-red-soft">
                O plano não cobre a seleção atual. Escolha outro profissional, data ou horário, ou selecione
                expressamente um pagamento avulso para continuar.
              </p>
            )}
            <div className="grid gap-2.5 sm:grid-cols-2">
              {planoDisponivel && beneficio.data && (
                <button
                  type="button"
                  onClick={() => {
                    escolhaPagamentoExplicita.current = true
                    setValue('formaPagamento', 'plano')
                  }}
                  className={cn(
                    'rounded-lg border p-2.5 text-left sm:col-span-2',
                    formaPagamento === 'plano' ? 'border-[1.5px] border-gold bg-gold-soft' : 'border-border',
                  )}
                >
                  <div className={cn('text-[13px] font-semibold', formaPagamento === 'plano' && 'text-ink-gold')}>
                    Usar {beneficio.data.planName}
                    {beneficio.data.origem === 'rede' && (
                      <span className="ml-1 text-[11px] font-normal text-muted-foreground">
                        (plano da unidade {beneficio.data.redeOrigemNome ?? 'de origem'})
                      </span>
                    )}
                  </div>
                  <div className="mt-0.5 text-[11px] text-muted-foreground">
                    {beneficio.data.unlimited
                      ? 'Serviço incluído — uso ilimitado no ciclo'
                      : `Serviço incluído — ${beneficio.data.remaining} uso(s) restante(s)`}
                  </div>
                  {selecao.extras.length > 0 && (
                    <div className="mt-0.5 text-[11px] text-muted-foreground">
                      {extrasAPagar.length === 0
                        ? 'Os extras do horário também entram no plano.'
                        : `A pagar na barbearia: ${extrasAPagar.map((s) => s.nome).join(', ')} · ${formatBRL(extrasAPagar.reduce((t, s) => t + Number(s.preco ?? 0), 0))}`}
                    </div>
                  )}
                </button>
              )}
              {pixDisponivel && (
                <button
                  type="button"
                  onClick={() => {
                    escolhaPagamentoExplicita.current = true
                    setValue('formaPagamento', 'antecipado')
                  }}
                  className={cn(
                    'flex-1 rounded-lg border p-2.5 text-left',
                    formaPagamento === 'antecipado' ? 'border-[1.5px] border-gold bg-gold-soft' : 'border-border',
                  )}
                >
                  <div className={cn('text-[13px] font-semibold', formaPagamento === 'antecipado' && 'text-ink-gold')}>
                    Link de pagamento antecipado
                  </div>
                  <div className="mt-0.5 text-[11px] text-muted-foreground">
                    Enviar PIX por WhatsApp — garante o horário
                  </div>
                </button>
              )}
              <button
                type="button"
                onClick={() => {
                  escolhaPagamentoExplicita.current = true
                  setValue('formaPagamento', 'local')
                }}
                className={cn(
                  'flex-1 rounded-lg border p-2.5 text-left',
                  formaPagamento === 'local' ? 'border-[1.5px] border-gold bg-gold-soft' : 'border-border',
                )}
              >
                <div className={cn('text-[13px] font-semibold', formaPagamento === 'local' && 'text-ink-gold')}>
                  Pagar na hora
                </div>
                <div className="mt-0.5 text-[11px] text-muted-foreground">Cobrança na comanda</div>
              </button>
            </div>
          </div>

          <DialogFooter className="mt-1">
            <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
              Cancelar
            </Button>
            <Button
              type="submit"
              disabled={
                criar.isPending ||
                criarPix.isPending ||
                slots.length === 0 ||
                !vinculoValido ||
                (formaPagamento === 'plano' && !planoDisponivel)
              }
            >
              {formaPagamento === 'antecipado'
                ? 'Agendar e enviar link'
                : formaPagamento === 'plano'
                  ? 'Agendar pelo plano'
                  : 'Agendar'}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}
