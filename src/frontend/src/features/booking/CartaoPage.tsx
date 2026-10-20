import { useRef, useState } from 'react'
import { useOnline } from '@/pwa/context'
import { Navigate, useNavigate, useSearchParams } from 'react-router-dom'
import { toast } from 'sonner'
import { Check, CreditCard, Loader2 } from 'lucide-react'
import { useServicos } from '@/features/catalogo/api'
import { useCreateAgendamento } from '@/features/agenda/api'
import { useAddCustomerCard, useCustomerCards } from '@/features/assinaturas/api'
import { horaParaMinutos } from '@/features/agenda/constants'
import { mensagemErro } from '@/lib/http'
import { formatBRL } from '@/lib/format'
import { situacaoEstorno } from '@/lib/estorno'
import { cn } from '@/lib/utils'
import { CartaoVisual } from '@/components/shared/CartaoVisual'
import { useAuthStore } from '@/store/auth-store'
import { formatarDiaLongo } from './days'
import { useBookingStore } from './store'
import { montarSelecao } from './selecao'
import { pagarAgendamentoComCartao, useMetodosPagamento } from './payment-api'

const cartaoVazio = { number: '', holderName: '', expiry: '', ccv: '', postalCode: '', addressNumber: '' }

function formatNumber(value: string) {
  return value.replace(/\D/g, '').slice(0, 16).replace(/(.{4})/g, '$1 ').trim()
}

function formatExpiry(value: string) {
  const digits = value.replace(/\D/g, '').slice(0, 4)
  return digits.length > 2 ? `${digits.slice(0, 2)}/${digits.slice(2)}` : digits
}

function formatPostalCode(value: string) {
  const digits = value.replace(/\D/g, '').slice(0, 8)
  return digits.length > 5 ? `${digits.slice(0, 5)}-${digits.slice(5)}` : digits
}

const campo = 'w-full rounded-lg border border-border bg-surface-3 px-3 py-2.5 text-sm outline-none focus:border-gold'

/**
 * Pagamento do serviço À VISTA no cartão de crédito. O agendamento só é criado
 * na hora de pagar: se o cartão for recusado, o backend libera o horário e o
 * cliente tenta outro cartão aqui mesmo, com a mesma escolha de horário. O cartão
 * novo é salvo na carteira (tokenizado no Asaas) — o dado cru não vai para a
 * cobrança. O estorno solicitado após cancelamento depende da confirmação do provedor.
 */
export function CartaoPage() {
  const navigate = useNavigate()
  const online = useOnline()
  const { servicoId, adicionais, barbeiroId, dia, horario, setFormaPagamento, setAgendamentoCriadoId } = useBookingStore()
  const cliente = useAuthStore((s) => s.cliente)
  const { data: servicos = [] } = useServicos()
  const selecaoAtual = montarSelecao(servicos, servicoId, adicionais)
  // Diferença de um horário pelo plano já criado: paga só os extras, sem criar outro horário.
  const [params] = useSearchParams()
  const diferencaDe = params.get('diferenca') ?? undefined
  const { data: metodos } = useMetodosPagamento(servicoId, selecaoAtual.adicionaisIds, diferencaDe)
  const { data: cartoes = [] } = useCustomerCards()
  const adicionarCartao = useAddCustomerCard()
  const criar = useCreateAgendamento()

  const [escolhido, setEscolhido] = useState<string | null>(null)
  const [usarNovo, setUsarNovo] = useState(false)
  const [form, setForm] = useState(cartaoVazio)
  const [pagando, setPagando] = useState(false)
  const [cvvEmFoco, setCvvEmFoco] = useState(false)
  const emCurso = useRef(false)

  if (!servicoId || !dia || !horario) return <Navigate to="/agendar" replace />

  const servico = selecaoAtual.servico
  const cartaoId = escolhido ?? cartoes.find((c) => c.isDefault)?.id ?? cartoes[0]?.id ?? null
  const mostrarFormulario = usarNovo || cartoes.length === 0
  const valor = metodos?.valor ?? selecaoAtual.preco
  const soSinal = !diferencaDe && !!servico && metodos?.valor != null && metodos.valor < selecaoAtual.preco

  async function pagarDiferenca(agendamentoId: string, cardId: string) {
    try {
      const pagamento = await pagarAgendamentoComCartao(agendamentoId, cardId)
      if (pagamento.status === 'paid') {
        navigate('/agendar/sucesso')
      } else {
        toast.success('Pagamento em análise pela operadora. Você recebe a confirmação em instantes.')
        navigate('/agendamentos')
      }
    } catch (e) {
      // Recusa: o horário continua marcado pelo plano — dá para tentar outro cartão.
      toast.error(`${mensagemErro(e)} Seu horário continua marcado pelo plano.`)
    } finally {
      emCurso.current = false
      setPagando(false)
    }
  }

  function salvarCartao(event: React.FormEvent) {
    event.preventDefault()
    const [mes, ano] = form.expiry.split('/')
    if (!mes || ano?.length !== 2) {
      toast.error('Informe a validade no formato MM/AA.')
      return
    }
    adicionarCartao.mutate(
      {
        number: form.number.replace(/\D/g, ''),
        holderName: form.holderName.trim(),
        expiryMonth: Number(mes),
        expiryYear: 2000 + Number(ano),
        ccv: form.ccv,
        postalCode: form.postalCode.replace(/\D/g, ''),
        addressNumber: form.addressNumber.trim(),
      },
      {
        // Erros (CPF faltando, cartão inválido…) aparecem pelo aviso global.
        onSuccess: (novo) => {
          toast.success('Cartão salvo com segurança.')
          setEscolhido(novo.id)
          setUsarNovo(false)
          setForm(cartaoVazio)
        },
      },
    )
  }

  function pagar() {
    if (!servico || !cartaoId || !horario || emCurso.current) return
    emCurso.current = true
    setPagando(true)
    if (diferencaDe) {
      void pagarDiferenca(diferencaDe, cartaoId)
      return
    }
    setFormaPagamento('cartao')

    criar.mutate(
      {
        clienteId: cliente?.id ?? '',
        clienteNome: cliente?.nome ?? '',
        servicoId: servico.id,
        servicoNome: selecaoAtual.nome,
        servicosAdicionais: selecaoAtual.adicionaisIds,
        barbeiroId: barbeiroId ?? '',
        data: dia!,
        inicioMin: horaParaMinutos(horario),
        duracaoMin: selecaoAtual.duracaoMin,
        status: 'agendado',
        // O front nunca marca pago: quem confirma é o backend (Asaas).
        pago: false,
        assinante: false,
        formaPagamento: 'cartao',
      },
      {
        onSuccess: async (agendamento) => {
          try {
            const pagamento = await pagarAgendamentoComCartao(agendamento.id, cartaoId)
            setAgendamentoCriadoId(agendamento.id)
            const estorno = situacaoEstorno(pagamento, pagamento.status)
            if (estorno) {
              toast.info(`${estorno.rotulo}. ${estorno.descricao}`)
              navigate('/conta/extrato')
            } else if (pagamento.status === 'paid') {
              navigate('/agendar/sucesso')
            } else {
              toast.success('Pagamento em análise pela operadora. Você recebe a confirmação em instantes.')
              navigate('/agendamentos')
            }
          } catch (e) {
            // Recusa: o backend já liberou o horário — dá para tentar outro cartão aqui.
            toast.error(mensagemErro(e))
          } finally {
            emCurso.current = false
            setPagando(false)
          }
        },
        onError: () => {
          // O aviso global já mostra o motivo (ex.: horário acabou de ser ocupado).
          emCurso.current = false
          setPagando(false)
        },
      },
    )
  }

  return (
    <div className="flex flex-col p-5 pb-10">
      <div className="mb-5.5 flex w-full items-center gap-3">
        <button
          onClick={() => navigate('/agendar')}
          aria-label="Voltar ao agendamento"
          className="flex size-8.5 items-center justify-center rounded-lg border border-border text-foreground/80"
        >
          ←
        </button>
        <div className="text-[15px] font-bold">Pagamento com cartão</div>
      </div>

      <div className="text-center">
        <div className="text-2xl font-extrabold text-ink">{formatBRL(valor)}</div>
        <div className="mt-1 text-[12.5px] text-muted-foreground">
          {servico?.nome} · {formatarDiaLongo(dia)} {horario}
        </div>
        {soSinal && (
          <div className="mt-1 text-[11.5px] text-gold">
            Sinal para garantir o horário — o restante ({formatBRL(servico!.preco - valor)}) é pago na barbearia.
          </div>
        )}
      </div>

      <div className="mt-6 mb-2 text-xs font-semibold text-muted-foreground">Cartão de crédito</div>
      <div className="flex flex-col gap-2">
        {cartoes.map((c) => {
          const ativo = !usarNovo && c.id === cartaoId
          return (
            <button
              key={c.id}
              type="button"
              onClick={() => {
                setEscolhido(c.id)
                setUsarNovo(false)
              }}
              aria-pressed={ativo}
              className={cn(
                'flex items-center gap-3 rounded-xl border p-3 text-left',
                ativo ? 'border-gold bg-gold-soft' : 'border-border bg-surface-2',
              )}
            >
              <CreditCard className="size-4 text-gold" />
              <div className="flex-1 text-sm font-semibold">
                {c.brand} •••• {c.lastFour}
                <span className="ml-2 text-[11px] font-normal text-muted-foreground">
                  {String(c.expiryMonth).padStart(2, '0')}/{String(c.expiryYear).slice(-2)}
                </span>
              </div>
              {ativo && <Check className="size-4 text-gold" />}
            </button>
          )
        })}
        {cartoes.length > 0 && !usarNovo && (
          <button type="button" onClick={() => setUsarNovo(true)} className="text-left text-[12.5px] text-gold hover:underline">
            + Usar outro cartão
          </button>
        )}
      </div>

      {mostrarFormulario && (
        <form onSubmit={salvarCartao} className="mt-3 rounded-xl border border-gold/25 bg-background/40 p-3.5">
          <CartaoVisual
            numero={form.number}
            nome={form.holderName}
            validade={form.expiry}
            cvv={form.ccv}
            verso={cvvEmFoco}
            className="mb-4"
          />
          <label className="mb-1 block text-[11px] text-muted-foreground" htmlFor="pay-card-number">Número do cartão</label>
          <input id="pay-card-number" required value={form.number} onChange={(e) => setForm((f) => ({ ...f, number: formatNumber(e.target.value) }))} inputMode="numeric" autoComplete="cc-number" maxLength={19} placeholder="0000 0000 0000 0000" className={campo} />
          <label className="mt-2.5 mb-1 block text-[11px] text-muted-foreground" htmlFor="pay-holder">Nome impresso no cartão</label>
          <input id="pay-holder" required value={form.holderName} onChange={(e) => setForm((f) => ({ ...f, holderName: e.target.value.toUpperCase() }))} autoComplete="cc-name" className={`${campo} uppercase`} />
          <div className="mt-2.5 grid grid-cols-2 gap-2.5">
            <div>
              <label className="mb-1 block text-[11px] text-muted-foreground" htmlFor="pay-expiry">Validade</label>
              <input id="pay-expiry" required value={form.expiry} onChange={(e) => setForm((f) => ({ ...f, expiry: formatExpiry(e.target.value) }))} inputMode="numeric" maxLength={5} placeholder="MM/AA" className={campo} />
            </div>
            <div>
              <label className="mb-1 block text-[11px] text-muted-foreground" htmlFor="pay-cvv">CVV</label>
              <input id="pay-cvv" required value={form.ccv} onChange={(e) => setForm((f) => ({ ...f, ccv: e.target.value.replace(/\D/g, '').slice(0, 4) }))} onFocus={() => setCvvEmFoco(true)} onBlur={() => setCvvEmFoco(false)} inputMode="numeric" maxLength={4} placeholder="•••" className={campo} />
            </div>
          </div>
          <div className="mt-2.5 grid grid-cols-2 gap-2.5">
            <div>
              <label className="mb-1 block text-[11px] text-muted-foreground" htmlFor="pay-postal">CEP do titular</label>
              <input id="pay-postal" required value={form.postalCode} onChange={(e) => setForm((f) => ({ ...f, postalCode: formatPostalCode(e.target.value) }))} inputMode="numeric" maxLength={9} placeholder="00000-000" className={campo} />
            </div>
            <div>
              <label className="mb-1 block text-[11px] text-muted-foreground" htmlFor="pay-address-number">Número</label>
              <input id="pay-address-number" required value={form.addressNumber} onChange={(e) => setForm((f) => ({ ...f, addressNumber: e.target.value.slice(0, 20) }))} maxLength={20} className={campo} />
            </div>
          </div>
          <div className="mt-3 flex gap-2">
            {cartoes.length > 0 && (
              <button type="button" onClick={() => setUsarNovo(false)} className="flex-1 rounded-lg border border-border py-2.5 text-xs">
                Cancelar
              </button>
            )}
            <button disabled={adicionarCartao.isPending || !online} type="submit" className="flex-1 rounded-lg border border-gold py-2.5 text-xs font-bold text-gold disabled:opacity-60">
              {adicionarCartao.isPending ? 'Validando cartão…' : 'Salvar cartão'}
            </button>
          </div>
        </form>
      )}

      <button
        type="button"
        onClick={pagar}
        disabled={!cartaoId || mostrarFormulario || pagando || !online}
        aria-busy={pagando}
        className="mt-5 flex w-full items-center justify-center gap-2 rounded-xl bg-gold py-3.5 text-sm font-bold text-primary-foreground disabled:opacity-50"
      >
        {pagando ? (
          <>
            <Loader2 className="size-4 animate-spin" aria-hidden="true" /> Processando pagamento…
          </>
        ) : (
          `Pagar ${formatBRL(valor)}`
        )}
      </button>
      <p className="mt-3 text-center text-[11.5px] leading-relaxed text-muted-foreground">
        Pagamento à vista no crédito, sem parcelamento. Se o agendamento for cancelado, o estorno será solicitado
        no seu cartão. A conclusão depende da confirmação do provedor.
      </p>
    </div>
  )
}
