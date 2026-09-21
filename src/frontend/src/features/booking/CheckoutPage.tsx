import { useEffect, useRef, useState, type PointerEvent } from 'react'
import { useNavigate, useParams } from 'react-router-dom'
import { Check, CreditCard, LockKeyhole, Plus, Wifi } from 'lucide-react'
import { usePlanos } from '@/features/catalogo/api'
import { useAssinantes, useCreateMembership, useCustomerCards } from '@/features/assinaturas/api'
import { formatBRL } from '@/lib/format'
import { EmptyState } from '@/components/shared/EmptyState'
import { useAuthStore } from '@/store/auth-store'
import { toast } from 'sonner'
import { mensagemErro } from '@/lib/http'

export function CheckoutPage() {
  const { planoId } = useParams()
  const navigate = useNavigate()
  const { data: planos = [] } = usePlanos()
  const criarAssinatura = useCreateMembership()
  const cliente = useAuthStore((s) => s.cliente)
  const { data: assinaturas = [], isLoading: carregandoAssinatura } = useAssinantes({ enabled: !!cliente })
  const { data: cartoes = [], isLoading: carregandoCartoes } = useCustomerCards()
  const plano = planos.find((p) => p.id === planoId)
  const assinaturaAtual = assinaturas.find(
    (assinatura) => assinatura.clienteId === cliente?.id && assinatura.status !== 'cancelado',
  )
  const trocandoPlano = !!assinaturaAtual && assinaturaAtual.planoId !== plano?.id
  const mesmoPlano = !!assinaturaAtual && assinaturaAtual.planoId === plano?.id
  const cardRef = useRef<HTMLDivElement>(null)
  const escolhaInicializada = useRef(false)
  const [formaPagamento, setFormaPagamento] = useState<string>('novo')
  const [numero, setNumero] = useState('')
  const [validade, setValidade] = useState('')
  const [cvv, setCvv] = useState('')
  const [titular, setTitular] = useState(() => cliente?.nome.toUpperCase() ?? '')
  const [cep, setCep] = useState('')
  const [numeroEndereco, setNumeroEndereco] = useState('')
  const [showBack, setShowBack] = useState(false)

  useEffect(() => {
    if (carregandoCartoes || escolhaInicializada.current) return
    const cartaoAtual = cartoes.find((card) => card.id === assinaturaAtual?.paymentMethod?.id)
    const preferido = cartaoAtual ?? cartoes.find((card) => card.isDefault) ?? cartoes[0]
    setFormaPagamento(preferido?.id ?? 'novo')
    escolhaInicializada.current = true
  }, [assinaturaAtual?.paymentMethod?.id, carregandoCartoes, cartoes])

  if (!plano) return <EmptyState title="Plano não encontrado" />

  function assinar() {
    if (!cliente || !plano) return

    if (formaPagamento !== 'novo') {
      criarAssinatura.mutate(
        { planoId: plano.id, cardId: formaPagamento },
        {
          onSuccess: () =>
            navigate('/assinar/sucesso', {
              state: { planoId: plano.id, trocandoPlano },
            }),
          onError: (error) => toast.error(mensagemErro(error)),
        },
      )
      return
    }

    const [month, shortYear] = validade.split('/')
    if (
      numero.replace(/\D/g, '').length < 13 ||
      !month ||
      shortYear?.length !== 2 ||
      cvv.length < 3 ||
      !titular.trim()
    ) {
      toast.error('Confira os dados do cartão antes de continuar.')
      return
    }
    if (cep.replace(/\D/g, '').length !== 8 || !numeroEndereco.trim()) {
      toast.error('Informe o CEP e o número do endereço do titular.')
      return
    }

    criarAssinatura.mutate(
      {
        planoId: plano.id,
        number: numero.replace(/\D/g, ''),
        holderName: titular.trim(),
        expiryMonth: Number(month),
        expiryYear: 2000 + Number(shortYear),
        ccv: cvv,
        postalCode: cep.replace(/\D/g, ''),
        addressNumber: numeroEndereco.trim(),
      },
      {
        onSuccess: () =>
          navigate('/assinar/sucesso', {
            state: { planoId: plano.id, trocandoPlano },
          }),
        onError: (error) => toast.error(mensagemErro(error)),
      },
    )
  }

  function formatCardNumber(value: string) {
    return value
      .replace(/\D/g, '')
      .slice(0, 16)
      .replace(/(.{4})/g, '$1 ')
      .trim()
  }

  function formatExpiry(value: string) {
    const digits = value.replace(/\D/g, '').slice(0, 4)
    return digits.length > 2 ? `${digits.slice(0, 2)}/${digits.slice(2)}` : digits
  }

  function cardNumberPreview() {
    return (
      numero
        .replace(/\s/g, '')
        .padEnd(16, '•')
        .match(/.{1,4}/g)
        ?.join(' ') ?? '•••• •••• •••• ••••'
    )
  }

  function tiltCard(event: PointerEvent<HTMLDivElement>) {
    if (!cardRef.current || showBack) return
    const bounds = event.currentTarget.getBoundingClientRect()
    const x = (event.clientX - bounds.left) / bounds.width - 0.5
    const y = (event.clientY - bounds.top) / bounds.height - 0.5
    cardRef.current.style.setProperty('--card-rx', `${-y * 10}deg`)
    cardRef.current.style.setProperty('--card-ry', `${x * 14}deg`)
    cardRef.current.style.setProperty('--card-glow-x', `${(x + 0.5) * 100}%`)
    cardRef.current.style.setProperty('--card-glow-y', `${(y + 0.5) * 100}%`)
  }

  function resetTilt() {
    cardRef.current?.style.setProperty('--card-rx', '0deg')
    cardRef.current?.style.setProperty('--card-ry', '0deg')
  }

  return (
    <div className="p-5 pb-10">
      <div className="mb-5 flex items-center gap-3">
        <button
          onClick={() => navigate('/')}
          className="flex size-8.5 items-center justify-center rounded-lg border border-border text-foreground/80"
        >
          ←
        </button>
        <div className="text-[15px] font-bold">{trocandoPlano ? 'Trocar de plano' : 'Assinar plano'}</div>
      </div>

      <div className="mb-4.5 rounded-2xl border border-gold/45 bg-gold-soft p-4">
        <div className="flex items-baseline justify-between">
          <span className="text-[15px] font-bold text-ink-gold">{plano.nome}</span>
          <span>
            <span className="text-xl font-extrabold text-ink">{formatBRL(plano.precoMensal)}</span>
            <span className="text-[11.5px] text-muted-foreground">/mês</span>
          </span>
        </div>
        <div className="mt-2 text-[12.5px] leading-loose text-foreground/85">
          {plano.servicosIncluidos.map((i) => (
            <div key={i.servicoId}>
              ✓ {i.quantidade === 'ilimitado' ? 'Ilimitado' : `${i.quantidade}×`} {i.servicoNome}
            </div>
          ))}
          {plano.beneficiosExtras && <div>✓ {plano.beneficiosExtras}</div>}
        </div>
      </div>

      {carregandoAssinatura ? (
        <div className="rounded-xl border border-border bg-surface-2 p-5 text-center text-xs text-muted-foreground">
          Verificando sua assinatura…
        </div>
      ) : mesmoPlano ? (
        <div className="rounded-2xl border border-gold/40 bg-gold-soft p-5 text-center">
          <div className="text-sm font-bold text-ink-gold">Este já é o seu plano atual</div>
          <p className="mt-2 text-xs leading-relaxed text-muted-foreground">
            Você pode consultar cobranças, cartão vinculado e cancelamento na área da assinatura.
          </p>
          <button
            onClick={() => navigate('/conta/assinaturas')}
            className="mt-4 w-full rounded-xl bg-gold py-3 text-sm font-bold text-primary-foreground"
          >
            Gerenciar assinatura
          </button>
        </div>
      ) : (
        <>
          {trocandoPlano && (
            <div className="mb-5 rounded-xl border border-border bg-surface-2 p-3.5 text-xs leading-relaxed text-foreground/80">
              Você está trocando <strong className="text-foreground">{assinaturaAtual?.planoNome}</strong> por{' '}
              <strong className="text-ink-gold">{plano.nome}</strong>. Os benefícios serão atualizados agora, e o novo
              valor será aplicado na próxima cobrança; a cobrança atual não será refeita.
            </div>
          )}

          {carregandoCartoes && (
            <div className="mb-5 rounded-xl border border-border bg-surface-2 p-4 text-center text-xs text-muted-foreground">
              Carregando cartões vinculados…
            </div>
          )}

          {cartoes.length > 0 && (
            <fieldset className="mb-5">
              <legend className="mb-2 text-xs font-semibold text-foreground/80">Forma de pagamento</legend>
              <div className="space-y-2" role="radiogroup" aria-label="Forma de pagamento">
                {cartoes.map((card) => {
                  const selecionado = formaPagamento === card.id
                  return (
                    <button
                      key={card.id}
                      type="button"
                      role="radio"
                      aria-checked={selecionado}
                      onClick={() => setFormaPagamento(card.id)}
                      className={`flex w-full items-center gap-3 rounded-xl border p-3.5 text-left transition ${
                        selecionado ? 'border-gold bg-gold-soft' : 'border-border bg-surface-2 hover:border-gold/60'
                      }`}
                    >
                      <span className="flex size-9 shrink-0 items-center justify-center rounded-lg bg-surface-3 text-gold">
                        <CreditCard size={18} />
                      </span>
                      <span className="min-w-0 flex-1">
                        <span className="block text-sm font-semibold">
                          {card.brand} •••• {card.lastFour}
                        </span>
                        <span className="mt-0.5 block text-[11px] text-muted-foreground">
                          Validade {String(card.expiryMonth).padStart(2, '0')}/{String(card.expiryYear).slice(-2)}
                          {card.isDefault ? ' · cartão principal' : ''}
                        </span>
                      </span>
                      <span
                        className={`size-4 rounded-full border-2 ${selecionado ? 'border-[5px] border-gold' : 'border-muted-2'}`}
                      />
                    </button>
                  )
                })}
                <button
                  type="button"
                  role="radio"
                  aria-checked={formaPagamento === 'novo'}
                  onClick={() => setFormaPagamento('novo')}
                  className={`flex w-full items-center gap-3 rounded-xl border p-3.5 text-left transition ${
                    formaPagamento === 'novo'
                      ? 'border-gold bg-gold-soft'
                      : 'border-border bg-surface-2 hover:border-gold/60'
                  }`}
                >
                  <span className="flex size-9 shrink-0 items-center justify-center rounded-lg bg-surface-3 text-gold">
                    <Plus size={18} />
                  </span>
                  <span className="flex-1 text-sm font-semibold">Usar um novo cartão</span>
                  <span
                    className={`size-4 rounded-full border-2 ${formaPagamento === 'novo' ? 'border-[5px] border-gold' : 'border-muted-2'}`}
                  />
                </button>
              </div>
            </fieldset>
          )}

          {!carregandoCartoes && formaPagamento === 'novo' && (
            <>
              <div
                className="payment-card-scene mx-auto my-7 w-full max-w-[370px]"
                onPointerMove={tiltCard}
                onPointerLeave={resetTilt}
                aria-label="Prévia do cartão"
              >
                <div ref={cardRef} className={`payment-card-tilt ${showBack ? 'is-flipped' : ''}`}>
                  <div className="payment-card-face payment-card-front">
                    <div className="payment-card-glow" />
                    <div className="relative z-10 flex items-start justify-between">
                      <div>
                        <div className="payment-card-brand font-display text-lg tracking-[0.16em] text-[#f4df97]">
                          N'OURO
                        </div>
                        <div className="payment-card-membership mt-0.5 text-[9px] font-semibold tracking-[0.22em] text-white/45">
                          MEMBERSHIP
                        </div>
                      </div>
                      <Wifi
                        className="payment-card-contactless rotate-90 text-[#e9cc69]/75"
                        size={25}
                        strokeWidth={1.7}
                      />
                    </div>
                    <div className="payment-card-chip relative z-10 mt-8 h-8 w-11 rounded-md border border-[#e9cc69]/40 bg-[linear-gradient(135deg,#dcb951,#7e6114_52%,#efd77e)] shadow-inner" />
                    <div className="payment-card-number relative z-10 mt-5 font-mono text-[clamp(17px,5vw,21px)] tracking-[0.12em] text-white drop-shadow-md">
                      {cardNumberPreview()}
                    </div>
                    <div className="payment-card-details relative z-10 mt-4 flex items-end justify-between gap-6 px-0.5 pb-1">
                      <div className="min-w-0">
                        <div className="payment-card-detail-label text-[8px] font-bold tracking-[0.2em] text-white/35">
                          TITULAR DO CARTÃO
                        </div>
                        <div className="payment-card-detail-value mt-1 truncate text-[11px] font-semibold tracking-[0.1em] text-white/90">
                          {titular || 'SEU NOME'}
                        </div>
                      </div>
                      <div className="shrink-0 text-right">
                        <div className="payment-card-detail-label text-[8px] font-bold tracking-[0.2em] text-white/35">
                          VALIDADE
                        </div>
                        <div className="payment-card-detail-value mt-1 text-[11px] font-semibold tracking-[0.1em] text-white/90">
                          {validade || 'MM/AA'}
                        </div>
                      </div>
                    </div>
                  </div>

                  <div className="payment-card-face payment-card-back">
                    <div className="mt-6 h-11 w-full bg-black/75" />
                    <div className="mx-5 mt-5 flex h-10 items-center rounded bg-[#e9e5d8] px-3 text-right">
                      <span className="flex-1 font-mono text-[10px] tracking-widest text-black/25">
                        AUTHORIZED SIGNATURE
                      </span>
                      <span className="ml-3 rounded bg-white px-2 py-1 font-mono text-xs font-bold text-black">
                        {cvv || '•••'}
                      </span>
                    </div>
                    <div className="mx-5 mt-5 flex items-center gap-2 text-[9px] leading-relaxed text-white/45">
                      <LockKeyhole size={14} className="shrink-0 text-[#e9cc69]" />
                      Seus dados são protegidos e transmitidos de forma segura.
                    </div>
                  </div>
                </div>
              </div>

              <div className="mb-4 flex items-center justify-center gap-2 text-[11px] font-medium text-muted-foreground">
                <LockKeyhole size={13} className="text-gold" />
                Ambiente seguro para seus dados de pagamento
              </div>

              <label htmlFor="card-number" className="mb-1.5 block text-xs font-semibold text-foreground/80">
                Número do cartão
              </label>
              <div className="relative">
                <CreditCard className="absolute left-3.5 top-1/2 -translate-y-1/2 text-muted-2" size={17} />
                <input
                  id="card-number"
                  value={numero}
                  onChange={(event) => setNumero(formatCardNumber(event.target.value))}
                  inputMode="numeric"
                  autoComplete="cc-number"
                  maxLength={19}
                  placeholder="0000 0000 0000 0000"
                  className="w-full rounded-xl border border-border bg-surface-3 py-3 pl-11 pr-3.5 font-mono text-sm tracking-wide outline-none transition focus:border-gold focus:ring-3 focus:ring-gold/10"
                />
              </div>
              <div className="mt-3 grid grid-cols-2 gap-3">
                <div>
                  <label htmlFor="card-expiry" className="mb-1.5 block text-xs font-semibold text-foreground/80">
                    Validade
                  </label>
                  <input
                    id="card-expiry"
                    value={validade}
                    onChange={(event) => setValidade(formatExpiry(event.target.value))}
                    inputMode="numeric"
                    autoComplete="cc-exp"
                    maxLength={5}
                    placeholder="MM/AA"
                    className="w-full rounded-xl border border-border bg-surface-3 px-3.5 py-3 font-mono text-sm outline-none transition focus:border-gold focus:ring-3 focus:ring-gold/10"
                  />
                </div>
                <div>
                  <label htmlFor="card-cvv" className="mb-1.5 block text-xs font-semibold text-foreground/80">
                    CVV
                  </label>
                  <input
                    id="card-cvv"
                    value={cvv}
                    onChange={(event) => setCvv(event.target.value.replace(/\D/g, '').slice(0, 4))}
                    onFocus={() => setShowBack(true)}
                    onBlur={() => setShowBack(false)}
                    inputMode="numeric"
                    autoComplete="cc-csc"
                    maxLength={4}
                    placeholder="•••"
                    className="w-full rounded-xl border border-border bg-surface-3 px-3.5 py-3 font-mono text-sm outline-none transition focus:border-gold focus:ring-3 focus:ring-gold/10"
                  />
                </div>
              </div>
              <label htmlFor="card-holder" className="mt-3 mb-1.5 block text-xs font-semibold text-foreground/80">
                Nome impresso no cartão
              </label>
              <input
                id="card-holder"
                value={titular}
                onChange={(event) => setTitular(event.target.value.toUpperCase().slice(0, 28))}
                autoComplete="cc-name"
                className="w-full rounded-xl border border-border bg-surface-3 px-3.5 py-3 text-sm uppercase tracking-wide outline-none transition focus:border-gold focus:ring-3 focus:ring-gold/10"
              />

              <div className="mt-3 grid grid-cols-[1fr_0.65fr] gap-3">
                <div>
                  <label htmlFor="card-postal-code" className="mb-1.5 block text-xs font-semibold text-foreground/80">
                    CEP do titular
                  </label>
                  <input
                    id="card-postal-code"
                    value={cep}
                    onChange={(event) => {
                      const digits = event.target.value.replace(/\D/g, '').slice(0, 8)
                      setCep(digits.length > 5 ? `${digits.slice(0, 5)}-${digits.slice(5)}` : digits)
                    }}
                    inputMode="numeric"
                    autoComplete="postal-code"
                    maxLength={9}
                    placeholder="00000-000"
                    className="w-full rounded-xl border border-border bg-surface-3 px-3.5 py-3 text-sm outline-none transition focus:border-gold focus:ring-3 focus:ring-gold/10"
                  />
                </div>
                <div>
                  <label
                    htmlFor="card-address-number"
                    className="mb-1.5 block text-xs font-semibold text-foreground/80"
                  >
                    Número
                  </label>
                  <input
                    id="card-address-number"
                    value={numeroEndereco}
                    onChange={(event) => setNumeroEndereco(event.target.value.slice(0, 20))}
                    autoComplete="address-line2"
                    maxLength={20}
                    placeholder="123"
                    className="w-full rounded-xl border border-border bg-surface-3 px-3.5 py-3 text-sm outline-none transition focus:border-gold focus:ring-3 focus:ring-gold/10"
                  />
                </div>
              </div>
            </>
          )}

          <div className="mt-4 text-[11.5px] leading-relaxed text-muted-2">
            {trocandoPlano
              ? 'O novo valor será aplicado à recorrência existente na próxima cobrança. Você pode manter o cartão vinculado ou escolher um novo.'
              : 'A primeira cobrança é feita agora; as próximas se repetem a cada ciclo do plano. Cancele quando quiser pelo app — os benefícios permanecem até o fim do ciclo pago. Sem multa de cancelamento.'}
          </div>

          <button
            onClick={assinar}
            disabled={criarAssinatura.isPending || carregandoCartoes}
            className="mt-4.5 flex w-full items-center justify-center gap-2 rounded-xl bg-gold py-3.5 text-[15px] font-bold text-primary-foreground transition hover:-translate-y-0.5 hover:bg-gold-hover hover:shadow-[0_10px_30px_rgba(201,162,39,0.2)] disabled:pointer-events-none disabled:opacity-60"
          >
            {criarAssinatura.isPending ? (
              trocandoPlano ? (
                'Processando troca…'
              ) : (
                'Processando assinatura…'
              )
            ) : (
              <>
                <Check size={17} strokeWidth={2.5} />
                {trocandoPlano
                  ? `Confirmar troca para ${plano.nome}`
                  : `Assinar por ${formatBRL(plano.precoMensal)}/mês`}
              </>
            )}
          </button>
        </>
      )}
    </div>
  )
}
