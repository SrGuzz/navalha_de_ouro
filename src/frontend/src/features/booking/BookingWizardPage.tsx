import { Fragment, useEffect, useRef, useState } from 'react'
import { useOnline } from '@/pwa/context'
import { useNavigate } from 'react-router-dom'
import { Check, Clock, CreditCard, Loader2, Plus, Store } from 'lucide-react'
import { toast } from 'sonner'
import { useBarbeiros, useServicos } from '@/features/catalogo/api'
import { useBarbearia } from '@/features/configuracoes/api'
import { useAgendamentos, useCreateAgendamento, useDisponibilidade, useUpdateAgendamento } from '@/features/agenda/api'
import { atualizarPerfilCliente } from '@/features/auth/api'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { cn } from '@/lib/utils'
import { format } from 'date-fns'
import { diaDaSemanaISO, janelaDoDia, minutosAgora } from '@/lib/expediente'
import { cpfDigitos, cpfValido, formatarCpf } from '@/lib/cpf'
import { gerarDiasDisponiveis, formatarDiaLongo } from './days'
import { calcularSlots, calcularSlotsQualquer } from './availability'
import { useBookingStore } from './store'
import { authSnapshot, patchCliente, useAuthStore } from '@/store/auth-store'
import { horaParaMinutos } from '@/features/agenda/constants'
import { useMetodosPagamento } from './payment-api'
import { ApiError } from '@/lib/http'
import { useMembershipBenefit } from '@/features/assinaturas/api'
import { EntrarListaEspera } from '@/features/lista-espera/EntrarListaEspera'
import { formatBRL, formatNota } from '@/lib/format'
import { MAX_ADICIONAIS, montarSelecao } from './selecao'
import { ConteudoDoAvatar } from '@/components/shared/FotoAvatar'

const TITULOS = ['Escolha o serviço', 'Escolha o profissional', 'Data e horário', 'Confirme seu agendamento']

export function BookingWizardPage() {
  const navigate = useNavigate()
  const online = useOnline()
  const { data: servicos = [] } = useServicos()
  const { data: barbeiros = [], isSuccess: barbeirosCarregados } = useBarbeiros()
  // Um só profissional ativo: não há o que escolher — o passo 2 é pulado e
  // ele já vem selecionado (o resumo e os horários mostram o nome dele).
  const unicoBarbeiro = barbeirosCarregados && barbeiros.length === 1 ? barbeiros[0] : null
  const { data: barbearia } = useBarbearia()
  const criar = useCreateAgendamento()
  const atualizar = useUpdateAgendamento()
  // Rota protegida por RequireCliente: sempre há um cliente logado aqui.
  const cliente = useAuthStore((s) => s.cliente)
  const clienteToken = useAuthStore((s) => s.clienteToken)
  const [cpf, setCpf] = useState(() => formatarCpf(cliente?.cpf ?? ''))
  const [salvandoCpf, setSalvandoCpf] = useState(false)
  const [acaoEmCurso, setAcaoEmCurso] = useState<'pix' | 'local' | 'plano' | null>(null)
  const [avulso, setAvulso] = useState(false)
  const acaoEmCursoRef = useRef(false)

  const {
    step,
    reagendamentoId,
    reagendamentoUsaPlano,
    servicoId,
    adicionais,
    barbeiroId,
    dia,
    horario,
    setStep,
    setServico,
    toggleAdicional,
    setBarbeiro,
    setDia,
    setHorario,
    setFormaPagamento,
    setAgendamentoCriadoId,
    reset,
  } = useBookingStore()
  const reagendando = !!reagendamentoId
  // Métodos online que a barbearia realmente aceita (conta de recebimento).
  const selecao = montarSelecao(servicos, servicoId, adicionais)
  const { data: metodosPagamento } = useMetodosPagamento(servicoId, selecao.adicionaisIds)
  const cartaoDisponivel = !!metodosPagamento?.cartao
  const pixDisponivel = !!metodosPagamento?.pix
  // Proteção contra faltas (o backend aplica a mesma regra ao criar).
  const pagarNoLocal = metodosPagamento?.local !== false
  const bloqueado = metodosPagamento?.bloqueado === true

  const servico = servicos.find((s) => s.id === servicoId)
  const barbeiro = barbeiros.find((b) => b.id === barbeiroId)

  // Só dias em que a barbearia abre e o profissional escolhido atende — e, no
  // caso de hoje, apenas se ainda houver horário por vir para a duração do serviço.
  const dias = gerarDiasDisponiveis(barbearia, barbeiro, selecao.duracaoMin || 30)
  const diaSelecionado = dia && dias.some((d) => d.key === dia) ? dia : (dias[0]?.key ?? '')

  // Trocar de profissional pode invalidar o dia já escolhido (escalas diferem).
  useEffect(() => {
    if (diaSelecionado && diaSelecionado !== dia) setDia(diaSelecionado)
  }, [diaSelecionado, dia, setDia])

  const { data: agendamentosDoDia = [] } = useAgendamentos(diaSelecionado)
  const janela = diaSelecionado ? janelaDoDia(diaDaSemanaISO(diaSelecionado), barbearia, barbeiro) : null
  // No dia de hoje, não oferece horário que já passou.
  const ehHoje = diaSelecionado === format(new Date(), 'yyyy-MM-dd')
  // Hoje: só a partir de agora + a antecedência mínima configurada.
  const minInicio = ehHoje ? minutosAgora() + (barbearia?.regras?.minAdvanceMinutes ?? 0) : 0
  const passo = barbearia?.regras?.slotMinutes || 30
  const duracao = selecao.duracaoMin || 30
  const consultarPlano = !reagendando || reagendamentoUsaPlano
  const beneficio = useMembershipBenefit(
    consultarPlano ? servicoId : undefined,
    consultarPlano ? diaSelecionado : undefined,
    undefined,
    horario ? horaParaMinutos(horario) : undefined,
    barbeiroId,
    duracao,
    reagendamentoUsaPlano ? reagendamentoId : undefined,
    reagendando ? [] : selecao.adicionaisIds,
  )
  const beneficioSemHora = useMembershipBenefit(
    !reagendando && barbeiroId === 'any' ? servicoId : undefined,
    !reagendando && barbeiroId === 'any' ? diaSelecionado : undefined,
    undefined,
    undefined,
    'any',
    duracao,
  )
  const rebookPlanoBloqueado =
    !!reagendamentoUsaPlano &&
    (beneficio.isLoading || beneficio.isFetching || beneficio.isError || !beneficio.data?.canUse)
  const usarPlano =
    !reagendando &&
    !avulso &&
    beneficio.data?.isSubscriber &&
    beneficio.data?.serviceCovered
  const profissionaisDoPlano = (barbeiroId === 'any' ? (beneficioSemHora.data ?? beneficio.data) : beneficio.data)
    ?.professionals
  const barbeirosParaAny =
    usarPlano && profissionaisDoPlano
      ? barbeiros.filter((b) => profissionaisDoPlano.some((p) => p.barberId === b.id && p.canUse))
      : barbeiros
  // "Sem preferência" une a disponibilidade de todos os barbeiros; um profissional
  // específico usa a janela (barbearia ∩ escala) dele.
  // A grade sai do expediente; o servidor confirma o que está livre de fato
  // (intervalo do profissional, folgas e feriados entram só lá).
  const { data: disponibilidade } = useDisponibilidade(barbeiroId || undefined, diaSelecionado, duracao, reagendamentoId || undefined)
  const ocupacaoDoDia = reagendando
    ? agendamentosDoDia.filter((a) => a.id !== reagendamentoId)
    : agendamentosDoDia
  const livresNoServidor = Array.isArray(disponibilidade?.slots)
    ? new Set(disponibilidade.slots.map((s) => s.hora))
    : null
  const slots = (
    barbeiroId === 'any'
      ? calcularSlotsQualquer(
          barbeirosParaAny,
          ocupacaoDoDia,
          barbearia,
          diaDaSemanaISO(diaSelecionado || format(new Date(), 'yyyy-MM-dd')),
          duracao,
          minInicio,
          passo,
        )
      : calcularSlots(barbeiroId, ocupacaoDoDia, janela, duracao, minInicio, passo)
  ).map((s) => {
    // A ocupação pública não contém IDs. Ao reagendar, o servidor já excluiu
    // somente a reserva autorizada e revalidou os conflitos de terceiros.
    if (reagendando && livresNoServidor) return { ...s, ocupado: !livresNoServidor.has(s.hora) }
    return livresNoServidor && !livresNoServidor.has(s.hora) ? { ...s, ocupado: true } : s
  })
  const nomeBarbeiro = barbeiroId === 'any' ? 'Qualquer disponível' : (barbeiro?.nome ?? '—')
  // Durante uma reconsulta o saldo anterior não vale: espera a resposta do servidor.
  const cobrePorAssinatura = !avulso && beneficio.data?.canUse === true && !beneficio.isFetching && !beneficio.isError
  // Extras do horário: os que o plano cobre (com saldo) saem de graça; os demais
  // são pagos na barbearia. Sem resposta do servidor, nenhum conta como coberto.
  const extrasPeloPlano = selecao.extras.filter((s) =>
    beneficio.data?.adicionais?.some((a) => a.servicoId === s.id && a.coberto),
  )
  const extrasAPagar = selecao.extras.filter((s) => !extrasPeloPlano.includes(s))
  const valorAPagarNoPlano = extrasAPagar.reduce((t, s) => t + Number(s.preco ?? 0), 0)
  // A diferença pode ser paga online quando a barbearia aceita PIX ou cartão
  // (o Asaas exige o CPF do pagador). Sem escolha, fica para pagar na barbearia.
  const [pagarDiferenca, setPagarDiferenca] = useState<'local' | 'pix' | 'cartao'>('local')
  const diferencaOnline = valorAPagarNoPlano > 0 && !!cliente?.cpf && (pixDisponivel || cartaoDisponivel)
  const planoDaRede = beneficio.data?.origem === 'rede'
  const processandoPagamento = acaoEmCurso !== null || salvandoCpf || criar.isPending || atualizar.isPending
  const profissionalSemCobertura = !!usarPlano && !!beneficio.data?.professionals && !beneficio.data?.canUse

  const canNext =
    (step === 1 && !!servicoId) ||
    (step === 2 && !!barbeiroId && !profissionalSemCobertura && !(usarPlano && beneficio.isFetching)) ||
    (step === 3 && !!horario && !profissionalSemCobertura && !(usarPlano && beneficio.isFetching))
  const ctaLabel = canNext
    ? 'Continuar'
    : step === 1
      ? 'Selecione um serviço'
      : step === 2
        ? 'Selecione um profissional'
        : 'Selecione um horário'

  function voltar() {
    if (reagendando && step === 3) {
      reset()
      navigate('/agendamentos')
      return
    }
    if (step === 3 && unicoBarbeiro) setStep(1)
    else if (step > 1) setStep((step - 1) as 1 | 2 | 3)
    else navigate('/')
  }

  function avancar() {
    if (!canNext) return
    if (step === 1 && unicoBarbeiro) {
      setBarbeiro(unicoBarbeiro.id)
      setStep(3)
      return
    }
    setStep((step + 1) as 2 | 3 | 4)
  }

  // Chegou ao passo 2 com um só profissional (ex.: voltou do resumo): segue direto.
  useEffect(() => {
    if (step === 2 && unicoBarbeiro) {
      setBarbeiro(unicoBarbeiro.id)
      setStep(3)
    }
  }, [step, unicoBarbeiro, setBarbeiro, setStep])

  // Contador sem o passo pulado: "Passo 2 de 3" na data e horário.
  const totalPassos = unicoBarbeiro && !reagendando ? 3 : 4
  const passoExibido = totalPassos === 3 && step > 2 ? step - 1 : step

  // Concorrência (Fase 16): se o horário foi ocupado entre a escolha e o envio,
  // o backend responde conflito (409) ou validação de disponibilidade (422).
  // Volta ao passo do horário — com a disponibilidade já invalidada pelo
  // onSettled, o slot reaparece como ocupado — preservando serviço/profissional/
  // data. A mensagem clara vem do MutationCache global (toast).
  function aoFalharCriacao(e: unknown) {
    if (!(e instanceof ApiError)) return

    if (e.status === 422 && e.errors?.barbeiroId) {
      setHorario('')
      // Com um só profissional não há outro a escolher: volta ao horário.
      if (unicoBarbeiro) {
        setStep(3)
        return
      }
      setBarbeiro('')
      setStep(2)
      return
    }

    if (e.status === 422 && (e.errors?.formaPagamento || e.errors?.assinatura)) {
      void beneficio.refetch()
      toast.error('A cobertura do plano mudou. Confira o profissional e o saldo antes de confirmar novamente.')
    }

    if (e.status === 409 || (e.status === 422 && e.errors?.inicioMin)) {
      setHorario('')
      setStep(3)
    }
  }

  function criarAgendamento(forma: 'cartao' | 'local' | 'plano', onDone: (id: string) => void) {
    if (!servico || acaoEmCursoRef.current) return
    acaoEmCursoRef.current = true
    setAcaoEmCurso(forma === 'plano' ? 'plano' : 'local')
    // Registra a forma para a tela de sucesso rotular corretamente (ex.: "local"
    // = "Horário reservado", nunca "Pagamento confirmado").
    setFormaPagamento(forma)
    criar.mutate(
      {
        clienteId: cliente?.id ?? '',
        clienteNome: cliente?.nome ?? '',
        servicoId: servico.id,
        servicoNome: selecao.nome,
        servicosAdicionais: selecao.adicionaisIds,
        // "any" vai cru para o backend, que escolhe um barbeiro realmente livre
        // no horário (não mais o primeiro fixo).
        barbeiroId: barbeiroId ?? '',
        data: diaSelecionado,
        inicioMin: horaParaMinutos(horario ?? '09:00'),
        duracaoMin: selecao.duracaoMin,
        status: 'agendado',
        // O front NUNCA marca "pago": o status do pagamento é do backend
        // (webhook do provedor / validação do plano). Aqui só informamos a
        // forma pretendida e se é uso de plano — o backend decide o pagamento.
        pago: false,
        // O backend ignora este indicador para clientes e valida a assinatura.
        assinante: false,
        formaPagamento: forma,
      },
      {
        onSuccess: (novo) => onDone(novo.id),
        onError: (e) => {
          aoFalharCriacao(e)
          acaoEmCursoRef.current = false
          setAcaoEmCurso(null)
        },
      },
    )
  }

  function confirmarReagendamento() {
    if (!reagendamentoId || !servico || !horario || acaoEmCursoRef.current || rebookPlanoBloqueado) return

    acaoEmCursoRef.current = true
    setAcaoEmCurso('local')
    atualizar.mutate(
      {
        id: reagendamentoId,
        patch: {
          barbeiroId: barbeiroId === 'any' ? undefined : barbeiroId,
          data: diaSelecionado,
          inicioMin: horaParaMinutos(horario),
          duracaoMin: selecao.duracaoMin,
        },
      },
      {
        onSuccess: () => {
          toast.success('Agendamento reagendado com sucesso.')
          reset()
          navigate('/agendamentos')
        },
        onError: (e) => {
          aoFalharCriacao(e)
          acaoEmCursoRef.current = false
          setAcaoEmCurso(null)
        },
      },
    )
  }

  async function pagarPix() {
    if (!servico || acaoEmCursoRef.current) return

    // Contas antigas podem ter sido criadas antes de o CPF passar a ser
    // obrigatório. Coleta e salva aqui, ANTES de criar a reserva, para nunca
    // ocupar um horário que o Asaas não conseguirá cobrar.
    if (!cliente?.cpf) {
      if (!cpfValido(cpf)) {
        toast.error('Informe um CPF válido para gerar o PIX.')
        return
      }
    }

    // Estado local + ref: o feedback aparece no mesmo clique e a ref impede
    // uma segunda execução antes mesmo de o React redesenhar o botão.
    acaoEmCursoRef.current = true
    setAcaoEmCurso('pix')
    setFormaPagamento('pix')

    if (!cliente?.cpf) {
      setSalvandoCpf(true)
      try {
        const snapshot = authSnapshot('cliente')
        const atualizado = await atualizarPerfilCliente({
          nome: cliente?.nome ?? '',
          email: cliente?.email ?? '',
          telefone: cliente?.telefone || null,
          cpf: cpfDigitos(cpf),
        })
        if (!clienteToken || !(await patchCliente(snapshot, atualizado))) {
          acaoEmCursoRef.current = false
          setAcaoEmCurso(null)
          return
        }
      } catch (e) {
        toast.error(e instanceof Error ? e.message : 'Não foi possível salvar o CPF.')
        acaoEmCursoRef.current = false
        setAcaoEmCurso(null)
        return
      } finally {
        setSalvandoCpf(false)
      }
    }

    criar.mutate(
      {
        clienteId: cliente?.id ?? '',
        clienteNome: cliente?.nome ?? '',
        servicoId: servico.id,
        servicoNome: selecao.nome,
        servicosAdicionais: selecao.adicionaisIds,
        // "any" vai cru para o backend, que escolhe um barbeiro realmente livre
        // no horário (não mais o primeiro fixo).
        barbeiroId: barbeiroId ?? '',
        data: diaSelecionado,
        inicioMin: horaParaMinutos(horario ?? '09:00'),
        duracaoMin: selecao.duracaoMin,
        status: 'agendado',
        pago: false,
        assinante: false,
        formaPagamento: 'pix',
      },
      {
        onSuccess: (novo) => {
          setAgendamentoCriadoId(novo.id)
          // O id na URL permite voltar à cobrança depois de recarregar a página.
          navigate(`/agendar/pix?agendamento=${encodeURIComponent(novo.id)}`)
        },
        onError: (e) => {
          aoFalharCriacao(e)
          acaoEmCursoRef.current = false
          setAcaoEmCurso(null)
        },
      },
    )
  }

  return (
    <div className="pb-27.5">
      <div className="px-5 pt-4.5">
        <div className="mb-3.5 flex items-center gap-3">
          <button
            onClick={voltar}
            disabled={processandoPagamento || !online}
            className="flex size-8.5 items-center justify-center rounded-lg border border-border text-foreground/80 hover:border-gold hover:text-gold disabled:cursor-not-allowed disabled:opacity-50"
          >
            ←
          </button>
          <div className="flex-1">
            <div className="text-[15px] font-bold">
              {reagendando && step === 3
                ? 'Escolha a nova data e horário'
                : reagendando && step === 4
                  ? 'Confirme o reagendamento'
                  : TITULOS[step - 1]}
            </div>
            <div className="text-[11.5px] text-muted-foreground">
              Passo {passoExibido} de {totalPassos}
            </div>
          </div>
          <div className="max-w-[120px] truncate font-display text-[13px] tracking-wide text-gold uppercase">
            {barbearia?.nome?.trim() ?? ''}
          </div>
        </div>
        <div className="h-1 overflow-hidden rounded-full bg-surface-3">
          <div
            className="h-full rounded-full bg-gold transition-[width] duration-300"
            style={{ width: `${(passoExibido / totalPassos) * 100}%` }}
          />
        </div>
      </div>

      {step === 1 && (
        <div className="flex flex-col gap-2.5 p-5">
          {servicos
            .filter((s) => s.ativo)
            .map((s) => {
              const on = s.id === servicoId
              return (
                <button
                  key={s.id}
                  onClick={() => setServico(s.id)}
                  className={cn(
                    'flex items-center gap-3 rounded-xl border p-3.5 text-left',
                    on ? 'border-gold bg-gold-soft' : 'border-border bg-surface-2 hover:border-gold',
                  )}
                >
                  <div
                    className={cn(
                      'flex size-5 flex-none items-center justify-center rounded-full border-[1.5px]',
                      on ? 'border-gold' : 'border-line-strong',
                    )}
                  >
                    {on && <div className="size-2.5 rounded-full bg-gold" />}
                  </div>
                  <div className="flex-1">
                    <div className="text-sm font-semibold">
                      {s.nome}{' '}
                      {s.tipo === 'combo' && (
                        <span className="rounded-full bg-gold-soft px-1.5 py-0.5 text-[10px] font-semibold text-gold">
                          COMBO
                        </span>
                      )}
                    </div>
                    <div className="mt-0.5 text-[11.5px] text-muted-foreground">{s.duracaoMin} min</div>
                  </div>
                  <div className="text-[14.5px] font-bold text-ink-gold">{formatBRL(Number(s.preco))}</div>
                </button>
              )
            })}
          {servico && servico.tipo !== 'combo' && !reagendando && (
            <AdicionaisDoHorario
              opcoes={servicos.filter((s) => s.ativo && s.tipo !== 'combo' && s.id !== servico.id)}
              escolhidos={selecao.adicionaisIds}
              onToggle={toggleAdicional}
              total={{ duracaoMin: selecao.duracaoMin, preco: selecao.preco }}
            />
          )}
        </div>
      )}

      {step === 2 && (
        <div className="grid grid-cols-2 gap-2.5 p-5">
          {usarPlano && (
            <p className="col-span-2 text-xs text-muted-foreground">
              Usando seu plano: somente profissionais com cobertura e saldo. Sem preferência considera apenas esses
              profissionais.
            </p>
          )}
          {beneficio.isFetching && (
            <p role="status" className="col-span-2 text-xs">
              Consultando cobertura dos profissionais…
            </p>
          )}
          {[
            ...barbeiros,
            ...(barbearia?.regras?.allowNoPreference
              ? [
                  {
                    id: 'any',
                    nome: 'Qualquer disponível',
                    iniciais: '✦',
                    especialidades: 'O primeiro barbeiro livre',
                    cor: '#8d8d88',
                    notaMedia: undefined as unknown as number,
                  },
                ]
              : []),
          ].map((b) => {
            const on = b.id === barbeiroId
            const cobertura = profissionaisDoPlano?.find((p) => p.barberId === b.id)
            const indisponivelNoPlano =
              !!usarPlano &&
              !!profissionaisDoPlano &&
              (b.id === 'any' ? barbeirosParaAny.length === 0 : !cobertura?.canUse)
            return (
              <button
                key={b.id}
                onClick={() => {
                  setBarbeiro(b.id)
                  setHorario('')
                }}
                disabled={indisponivelNoPlano || (!!usarPlano && beneficio.isFetching)}
                className={cn(
                  'rounded-xl border p-4 text-center disabled:opacity-50',
                  on ? 'border-gold bg-gold-soft' : 'border-border bg-surface-2 hover:border-gold',
                )}
              >
                <div
                  className="mx-auto mb-2 flex size-13 items-center justify-center rounded-full border-[1.5px] bg-surface-3 text-[15px] font-bold"
                  style={{ borderColor: b.cor, color: b.cor }}
                >
                  <ConteudoDoAvatar fotoUrl={'fotoUrl' in b ? b.fotoUrl : null}>{b.iniciais}</ConteudoDoAvatar>
                </div>
                <div className="text-[13.5px] font-semibold">{b.nome}</div>
                <div className="mt-0.5 text-[11px] text-gold">
                  {b.notaMedia ? `★ ${formatNota(b.notaMedia)}` : 'mais horários'}
                </div>
                <div className="mt-0.5 text-[10.5px] leading-tight text-muted-2">{b.especialidades}</div>
                {usarPlano && cobertura && (
                  <div className="mt-2 text-xs text-muted-foreground">
                    {cobertura.canUse
                      ? cobertura.remaining === null
                        ? 'Incluído no plano'
                        : `${cobertura.remaining} uso(s) disponível(is)`
                      : (cobertura.message ?? 'Não incluído neste plano')}
                  </div>
                )}
              </button>
            )
          })}
          {usarPlano && (
            <button type="button" className="col-span-2 text-xs underline" onClick={() => setAvulso(true)}>
              Agendar como avulso
            </button>
          )}
        </div>
      )}

      {step === 3 && (
        <div className="p-5">
          {reagendando && (
            <div className="mb-4 space-y-2 rounded-lg border border-border p-3 text-xs">
              <p>
                Você pode trocar o profissional. O plano e a disponibilidade serão revalidados; uma restrição ou cota
                esgotada impede a alteração e preserva o agendamento atual.
              </p>
              <label className="block">
                Profissional do reagendamento
                <select
                  aria-label="Profissional do reagendamento"
                  className="mt-1 w-full rounded-md border border-border bg-background p-2"
                  value={barbeiroId ?? ''}
                  onChange={(e) => {
                    setBarbeiro(e.target.value)
                    setHorario('')
                  }}
                >
                  {barbeiros.map((b) => (
                    <option key={b.id} value={b.id}>
                      {b.nome}
                    </option>
                  ))}
                </select>
              </label>
            </div>
          )}
          {reagendamentoUsaPlano && (
            <p role={rebookPlanoBloqueado ? 'alert' : 'status'} className="mb-3 text-xs">
              {beneficio.isFetching
                ? 'Consultando a cobertura contratada…'
                : beneficio.isError
                  ? 'Não foi possível consultar a cobertura. Tente novamente antes de confirmar.'
                  : (beneficio.data?.professionalMessage ??
                    beneficio.data?.message ??
                    'A cobertura será revalidada no envio.')}
            </p>
          )}
          {usarPlano && barbeiroId === 'any' && barbeirosParaAny.length === 0 && (
            <div className="mb-3 text-xs">
              <p role="alert">Nenhum profissional com saldo no plano está disponível para esta seleção.</p>
              <button type="button" className="mt-2 underline" onClick={() => setAvulso(true)}>
                Agendar como avulso
              </button>
            </div>
          )}
          {profissionalSemCobertura && barbeiroId !== 'any' && (
            <div className="mb-3 text-xs">
              <p role="alert">
                {beneficio.data?.professionalMessage ??
                  beneficio.data?.message ??
                  'O plano não cobre este profissional nesta seleção.'}
              </p>
              <button type="button" className="mt-2 underline" onClick={() => setAvulso(true)}>
                Agendar como avulso
              </button>
            </div>
          )}
          <div className="mb-3.5 flex gap-2 overflow-x-auto pb-1" aria-label="Dias disponíveis">
            {dias.map((d, i) => {
              const on = d.key === diaSelecionado
              // A janela pode passar de um mês: marca onde cada mês começa.
              const novoMes = i === 0 || dias[i - 1].mes !== d.mes
              return (
                <Fragment key={d.key}>
                  {novoMes && (
                    <div
                      aria-hidden
                      className="flex flex-none items-center pr-0.5 pl-1 text-[10.5px] font-bold tracking-wide text-gold uppercase [writing-mode:vertical-rl] rotate-180"
                    >
                      {d.mes}
                    </div>
                  )}
                  <button
                    onClick={() => setDia(d.key)}
                    aria-label={formatarDiaLongo(d.key)}
                    aria-pressed={on}
                    className={cn(
                      'w-15 flex-none rounded-xl border-[1.5px] py-2.5 text-center',
                      on ? 'border-gold bg-gold' : 'border-border bg-surface-2',
                    )}
                  >
                    <div
                      className={cn(
                        'text-[10.5px] font-semibold uppercase',
                        on ? 'text-primary-foreground/70' : 'text-muted-2',
                      )}
                    >
                      {d.weekday}
                    </div>
                    <div
                      className={cn('mt-0.5 text-[17px] font-bold', on ? 'text-primary-foreground' : 'text-foreground')}
                    >
                      {d.num}
                    </div>
                  </button>
                </Fragment>
              )
            })}
          </div>
          <div className="mb-2.5 text-xs font-semibold tracking-wide text-muted-foreground uppercase">
            Horários disponíveis — {nomeBarbeiro}
          </div>
          <div className="grid grid-cols-4 gap-2">
            {slots.map((s) => {
              const on = s.hora === horario
              return (
                <button
                  key={s.hora}
                  disabled={s.ocupado}
                  onClick={() => setHorario(s.hora)}
                  className={cn(
                    'rounded-lg border-[1.5px] py-2.5 text-center text-[13px] font-semibold',
                    s.ocupado
                      ? 'cursor-default border-surface-3 bg-surface-1 text-faint line-through'
                      : on
                        ? 'border-gold bg-gold text-primary-foreground'
                        : 'border-border bg-surface-2 text-foreground/85',
                  )}
                >
                  {s.hora}
                </button>
              )
            })}
          </div>
          {!reagendando && diaSelecionado && (
            <EntrarListaEspera
              data={diaSelecionado}
              servicoId={servicoId}
              barbeiroId={barbeiroId}
              semHorario={slots.every((s) => s.ocupado)}
            />
          )}
        </div>
      )}

      {step === 4 && servico && (
        <div className="p-5">
          <div className="flex flex-col gap-2.5 rounded-xl border border-border bg-surface-2 p-4 text-[13.5px]">
            <div className="flex justify-between">
              <span className="text-muted-foreground">Serviço</span>
              <span className="text-right font-semibold">{selecao.nome}</span>
            </div>
            <div className="flex justify-between">
              <span className="text-muted-foreground">Profissional</span>
              <span className="font-semibold">{nomeBarbeiro}</span>
            </div>
            <div className="flex justify-between">
              <span className="text-muted-foreground">Data e horário</span>
              <span className="font-semibold">
                {formatarDiaLongo(diaSelecionado)} · {horario}
              </span>
            </div>
            <div className="flex justify-between">
              <span className="text-muted-foreground">Duração</span>
              <span className="font-semibold">{selecao.duracaoMin} min</span>
            </div>
            <div className="flex items-baseline justify-between border-t border-border pt-2.5">
              <span className="text-muted-foreground">{reagendando ? 'Valor preservado' : 'Total'}</span>
              <span className={cn('text-[19px] font-bold', cobrePorAssinatura ? 'text-gold' : 'text-ink')}>
                {cobrePorAssinatura ? formatBRL(valorAPagarNoPlano) : formatBRL(selecao.preco)}
              </span>
            </div>
          </div>

          {reagendando ? (
            <>
              <div className="mt-4 rounded-xl border border-gold/35 bg-gold-soft p-3.5 text-[12.5px] leading-relaxed text-gold-text">
                O pagamento, o plano e o status atuais serão preservados. A data, o horário e o profissional escolhido
                serão revalidados antes da alteração.
              </div>
              <button
                onClick={confirmarReagendamento}
                disabled={processandoPagamento || !online || rebookPlanoBloqueado}
                className="mt-4 w-full rounded-xl bg-gold py-3.5 text-[14.5px] font-bold text-primary-foreground hover:bg-gold-hover disabled:cursor-wait disabled:opacity-70"
              >
                {atualizar.isPending ? 'Reagendando…' : 'Confirmar reagendamento'}
              </button>
            </>
          ) : !avulso && (beneficio.isLoading || beneficio.isFetching) ? (
            <div className="mt-4 flex items-center justify-center gap-2 rounded-xl border border-border bg-surface-2 p-4 text-xs text-muted-foreground">
              <Loader2 className="size-4 animate-spin" aria-hidden="true" /> Consultando os benefícios do seu plano…
            </div>
          ) : !avulso && beneficio.isError ? (
            <div className="mt-4 rounded-xl border border-red-500/35 bg-red-500/10 p-3.5 text-left">
              <div className="text-[13px] font-semibold text-red-300">Não foi possível consultar sua assinatura.</div>
              <button
                type="button"
                onClick={() => beneficio.refetch()}
                className="mt-2 text-xs font-bold text-gold hover:underline"
              >
                Tentar novamente
              </button>
              <button
                type="button"
                onClick={() => setAvulso(true)}
                className="mt-3 block text-xs font-bold text-gold hover:underline"
              >
                Continuar com pagamento avulso
              </button>
            </div>
          ) : cobrePorAssinatura ? (
            <>
              <div className="mt-3 flex items-start gap-2.5 rounded-xl border border-gold/40 bg-gold-soft p-3.5">
                <div className="flex size-5.5 flex-none items-center justify-center rounded-full bg-gold text-xs font-bold text-primary-foreground">
                  ✓
                </div>
                <div>
                  <div className="text-[13.5px] font-bold text-ink-gold">
                    {extrasAPagar.length === 0
                      ? `Incluído no ${beneficio.data?.planName} — sem custo adicional`
                      : `Pelo ${beneficio.data?.planName}: ${[servico.nome, ...extrasPeloPlano.map((s) => s.nome)].join(', ')}`}
                  </div>
                  {extrasAPagar.length > 0 && (
                    <div className="mt-0.5 text-xs text-gold-text">
                      A pagar na barbearia: {extrasAPagar.map((s) => s.nome).join(', ')} · {formatBRL(valorAPagarNoPlano)}
                    </div>
                  )}
                  {planoDaRede && (
                    <div className="mt-0.5 text-[11.5px] text-gold-text">
                      Plano da unidade {beneficio.data?.redeOrigemNome ?? 'de origem'}, usado nesta unidade.
                    </div>
                  )}
                  <div className="mt-0.5 text-xs text-gold-text">
                    {beneficio.data?.unlimited
                      ? 'Uso ilimitado durante o ciclo atual.'
                      : `${beneficio.data?.remaining} de ${beneficio.data?.limit} uso(s) disponível(is) neste ciclo.`}
                  </div>
                </div>
              </div>
              {valorAPagarNoPlano > 0 && (pixDisponivel || cartaoDisponivel) && (
                <fieldset className="mt-3 rounded-xl border border-border bg-surface-2 p-3.5">
                  <legend className="px-1 text-[12.5px] font-semibold">Como pagar a diferença ({formatBRL(valorAPagarNoPlano)})?</legend>
                  {!cliente?.cpf ? (
                    <p className="mt-1 text-[12px] text-muted-foreground">
                      Para pagar online, cadastre seu CPF em Minha conta. Sem ele, a diferença fica para pagar na barbearia.
                    </p>
                  ) : (
                    <div className="mt-1.5 grid gap-2 sm:grid-cols-3">
                      {(
                        [
                          ['pix', 'PIX agora', pixDisponivel],
                          ['cartao', 'Cartão agora', cartaoDisponivel],
                          ['local', 'Na barbearia', true],
                        ] as const
                      )
                        .filter(([, , ok]) => ok)
                        .map(([valor, rotulo]) => (
                          <label
                            key={valor}
                            className={cn(
                              'flex cursor-pointer items-center gap-2 rounded-lg border p-2.5 text-[13px] font-semibold',
                              'has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-gold',
                              pagarDiferenca === valor ? 'border-gold bg-gold-soft text-ink-gold' : 'border-border hover:border-gold',
                            )}
                          >
                            <input
                              type="radio"
                              name="pagar-diferenca"
                              className="sr-only"
                              checked={pagarDiferenca === valor}
                              onChange={() => setPagarDiferenca(valor)}
                            />
                            {valor === 'pix' ? (
                              <span className="text-[10px] font-extrabold">PIX</span>
                            ) : valor === 'cartao' ? (
                              <CreditCard className="size-4" aria-hidden />
                            ) : (
                              <Store className="size-4" aria-hidden />
                            )}
                            {rotulo}
                          </label>
                        ))}
                    </div>
                  )}
                </fieldset>
              )}
              <button
                onClick={() =>
                  criarAgendamento('plano', (id) => {
                    if (diferencaOnline && pagarDiferenca === 'pix') {
                      setAgendamentoCriadoId(id)
                      navigate(`/agendar/pix?agendamento=${encodeURIComponent(id)}&diferenca=1`)
                    } else if (diferencaOnline && pagarDiferenca === 'cartao') {
                      setAgendamentoCriadoId(id)
                      navigate(`/agendar/cartao?diferenca=${encodeURIComponent(id)}`)
                    } else {
                      navigate('/agendar/sucesso')
                    }
                  })
                }
                disabled={processandoPagamento || !online}
                className="mt-4 w-full rounded-xl bg-gold py-3.5 text-[14.5px] font-bold text-primary-foreground hover:bg-gold-hover disabled:cursor-wait disabled:opacity-70"
              >
                {acaoEmCurso === 'plano' ? 'Confirmando…' : 'Confirmar agendamento'}
              </button>
            </>
          ) : (
            <>
              {beneficio.data?.isSubscriber && (
                <div className="mt-3 rounded-xl border border-border bg-surface-2 p-3.5 text-left">
                  <div className="text-[13px] font-semibold">{beneficio.data.planName} ativo</div>
                  <div className="mt-1 text-xs leading-relaxed text-muted-foreground">{beneficio.data.message}</div>
                  <div className="mt-1 text-[11.5px] text-muted-2">
                    Escolha expressamente um pagamento avulso abaixo para continuar ou volte e altere o profissional.
                  </div>
                </div>
              )}
              <div className="mt-4.5 mb-2.5 text-xs font-semibold tracking-wide text-muted-foreground uppercase">
                Pagamento
              </div>
              {!cliente?.cpf && (
                <div className="mb-3 rounded-xl border border-gold/40 bg-gold-soft p-3.5 text-left">
                  <Label htmlFor="booking-cpf" className="mb-1.5 block text-xs font-semibold text-ink-gold">
                    CPF para gerar o PIX
                  </Label>
                  <Input
                    id="booking-cpf"
                    inputMode="numeric"
                    autoComplete="off"
                    value={cpf}
                    disabled={processandoPagamento || !online}
                    onChange={(e) => setCpf(formatarCpf(e.target.value))}
                    placeholder="000.000.000-00"
                    maxLength={14}
                  />
                  <p className="mt-1.5 text-[11.5px] leading-relaxed text-gold-text">
                    O Asaas exige o CPF do pagador. Ele será salvo no seu perfil antes de reservar o horário.
                  </p>
                </div>
              )}
              {bloqueado && (
                <div role="alert" className="rounded-xl border border-red-500/35 bg-red-500/10 p-3.5 text-[13px]">
                  <div className="font-semibold text-red-300">Agendamento online indisponível para o seu cadastro.</div>
                  <p className="mt-1 text-[12px] text-muted-foreground">
                    Fale com a barbearia para marcar seu horário.
                  </p>
                </div>
              )}
              <div className={cn('flex flex-col gap-2.5', bloqueado && 'hidden')}>
                {pixDisponivel && (
                  <button
                    onClick={pagarPix}
                    disabled={processandoPagamento || !online}
                    aria-busy={acaoEmCurso === 'pix'}
                    className="flex items-center gap-3 rounded-xl border-[1.5px] border-gold bg-gold-soft p-3.5 hover:bg-gold-soft/80 disabled:cursor-wait disabled:opacity-70"
                  >
                    <div className="flex size-8.5 flex-none items-center justify-center rounded-lg bg-gold text-[11px] font-extrabold text-primary-foreground">
                      {acaoEmCurso === 'pix' ? <Loader2 className="size-4 animate-spin" aria-hidden="true" /> : 'PIX'}
                    </div>
                    <div className="flex-1 text-left">
                      <div className="text-sm font-bold text-ink-gold">
                        {acaoEmCurso === 'pix' ? 'Preparando PIX…' : 'Pagar agora com PIX'}
                      </div>
                      <div className="mt-0.5 text-[11.5px] text-gold-text">
                        {acaoEmCurso === 'pix'
                          ? 'Aguarde, não feche esta tela'
                          : 'Garanta seu horário — confirmação imediata'}
                      </div>
                    </div>
                    <div className="text-gold">›</div>
                  </button>
                )}
                {/* Cartão só quando a barbearia aceita (conta de recebimento com
                    cartão habilitado). O agendamento é criado na tela do cartão,
                    na hora de pagar — nada é gravado ao só escolher o método. */}
                <button
                  type="button"
                  disabled={!cartaoDisponivel || processandoPagamento || !online}
                  aria-disabled={!cartaoDisponivel || processandoPagamento || !online}
                  title={cartaoDisponivel ? undefined : 'Método ainda não disponível'}
                  onClick={() => {
                    if (!cartaoDisponivel) return
                    setFormaPagamento('cartao')
                    navigate('/agendar/cartao')
                  }}
                  className={cn(
                    'flex items-center gap-3 rounded-xl border border-border bg-surface-2 p-3.5',
                    cartaoDisponivel ? 'hover:border-gold/60' : 'cursor-not-allowed opacity-55',
                  )}
                >
                  <div className="flex size-8.5 flex-none items-center justify-center rounded-lg bg-surface-3">
                    <CreditCard className="size-4 text-foreground/80" strokeWidth={1.8} />
                  </div>
                  <div className="flex-1 text-left">
                    <div className="text-sm font-semibold">Pagar com cartão</div>
                    <div className="mt-0.5 text-[11.5px] text-muted-foreground">
                      {cartaoDisponivel ? 'Crédito à vista — confirmação imediata' : 'Método ainda não disponível'}
                    </div>
                  </div>
                  {cartaoDisponivel && <div className="text-gold">›</div>}
                </button>
                {!pagarNoLocal && (
                  <p className="rounded-xl border border-border bg-surface-2 p-3 text-[12px] text-muted-foreground">
                    Esta barbearia pede um pagamento online (PIX ou cartão) para confirmar o horário.
                  </p>
                )}
                {pagarNoLocal && (
                  <button
                    onClick={() => criarAgendamento('local', () => navigate('/agendar/sucesso'))}
                    disabled={processandoPagamento || !online}
                    aria-busy={acaoEmCurso === 'local'}
                    className="flex items-center gap-3 rounded-xl border border-border bg-surface-2 p-3.5 hover:border-line-strong disabled:cursor-not-allowed disabled:opacity-50"
                  >
                    <div className="flex size-8.5 flex-none items-center justify-center rounded-lg bg-surface-3">
                      <Store className="size-4 text-foreground/80" strokeWidth={1.8} />
                    </div>
                    <div className="flex-1 text-left">
                      <div className="text-sm font-semibold">
                        {acaoEmCurso === 'local' ? 'Reservando horário…' : 'Pagar na barbearia'}
                      </div>
                      <div className="mt-0.5 text-[11.5px] text-muted-foreground">
                        {acaoEmCurso === 'local' ? 'Aguarde, não feche esta tela' : 'Sujeito à política de no-show'}
                      </div>
                    </div>
                    <div className="text-muted-2">›</div>
                  </button>
                )}
              </div>
            </>
          )}
        </div>
      )}

      {step < 4 && (
        <div className="fixed bottom-0 left-1/2 z-50 w-full max-w-(--client-col) -translate-x-1/2 bg-[linear-gradient(transparent,var(--site-surface)_30%)] px-4 pt-3 pb-4">
          <button
            disabled={!canNext}
            onClick={avancar}
            className={cn(
              'w-full rounded-xl py-3.5 text-[15px] font-bold',
              canNext ? 'cursor-pointer bg-gold text-primary-foreground' : 'cursor-default bg-surface-3 text-muted-2',
            )}
          >
            {ctaLabel}
          </button>
        </div>
      )}
    </div>
  )
}

/** Passo 1: outros serviços no mesmo horário, feitos em sequência pelo mesmo profissional. */
function AdicionaisDoHorario({
  opcoes,
  escolhidos,
  onToggle,
  total,
}: {
  opcoes: { id: string; nome: string; duracaoMin: number; preco: number }[]
  escolhidos: string[]
  onToggle: (id: string) => void
  total: { duracaoMin: number; preco: number }
}) {
  if (opcoes.length === 0) return null
  const cheio = escolhidos.length >= MAX_ADICIONAIS

  return (
    <fieldset className="mt-3 min-w-0">
      <legend className="sr-only">Serviços extras no mesmo horário</legend>
      <div className="mb-2.5 flex items-end justify-between gap-3">
        <div className="min-w-0">
          <div className="text-[14px] font-bold">Quer aproveitar o horário?</div>
          <div className="mt-0.5 text-[11.5px] text-muted-foreground">
            Feitos em sequência pelo mesmo profissional. Escolha até {MAX_ADICIONAIS}.
          </div>
        </div>
        <span
          className={cn(
            'flex-none rounded-full px-2 py-0.5 text-[11px] font-semibold tabular-nums',
            escolhidos.length > 0 ? 'bg-gold-soft text-gold' : 'bg-surface-3 text-muted-foreground',
          )}
        >
          {escolhidos.length}/{MAX_ADICIONAIS}
        </span>
      </div>

      <div className="flex flex-col gap-2">
        {opcoes.map((s) => {
          const marcado = escolhidos.includes(s.id)
          const bloqueado = !marcado && cheio
          return (
            <label
              key={s.id}
              className={cn(
                'flex min-w-0 items-center gap-3 rounded-xl border p-3 transition-colors',
                'has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-gold has-[:focus-visible]:ring-offset-1',
                marcado ? 'border-gold bg-gold-soft' : 'border-border bg-surface-2',
                bloqueado ? 'cursor-not-allowed opacity-50' : 'cursor-pointer',
                !marcado && !bloqueado && 'hover:border-gold',
              )}
            >
              <input
                type="checkbox"
                className="sr-only"
                checked={marcado}
                disabled={bloqueado}
                onChange={() => onToggle(s.id)}
              />
              <span
                aria-hidden
                className={cn(
                  'flex size-5 flex-none items-center justify-center rounded-[5px] border-[1.5px] transition-colors',
                  marcado ? 'border-gold bg-gold text-primary-foreground' : 'border-line-strong',
                )}
              >
                {marcado && <Check className="size-3.5" strokeWidth={3} />}
              </span>
              <span className="min-w-0 flex-1">
                <span className="block text-[13.5px] font-semibold break-words">{s.nome}</span>
                <span className="mt-0.5 flex items-center gap-1 text-[11.5px] text-muted-foreground">
                  <Clock className="size-3" aria-hidden />+{s.duracaoMin} min
                </span>
              </span>
              <span className="flex-none text-[13.5px] font-bold whitespace-nowrap text-ink-gold">
                <Plus className="mr-0.5 inline size-3 align-[-1px]" aria-hidden />
                {formatBRL(Number(s.preco))}
              </span>
            </label>
          )
        })}
      </div>

      {cheio && (
        <p className="mt-2 text-[11.5px] text-muted-foreground">Limite de {MAX_ADICIONAIS} serviços extras atingido.</p>
      )}

      {escolhidos.length > 0 && (
        <div
          className="mt-3 flex items-center justify-between gap-3 rounded-xl border border-gold/40 bg-surface-2 px-3.5 py-3"
          aria-live="polite"
        >
          <span className="min-w-0 text-[12.5px] text-muted-foreground">
            Total do horário · {total.duracaoMin} min
          </span>
          <span className="flex-none text-[15px] font-bold text-ink-gold">{formatBRL(total.preco)}</span>
        </div>
      )}
    </fieldset>
  )
}
