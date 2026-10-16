import { useState } from 'react'
import { useOnline } from '@/pwa/context'
import { ArrowLeft, Check, CreditCard, LoaderCircle, Plus, ShieldCheck, Trash2 } from 'lucide-react'
import { useNavigate } from 'react-router-dom'
import { toast } from 'sonner'
import {
  useAddCustomerCard,
  useAssinantes,
  useCancelMembership,
  useChangeSubscriptionCard,
  useCustomerCards,
  useMakeDefaultCard,
  useRemoveCustomerCard,
} from '@/features/assinaturas/api'
import { CartaoVisual } from '@/components/shared/CartaoVisual'
import { PlanoDeOutraUnidade } from '@/features/rede/PlanoDeOutraUnidade'
import { UsarEmOutraUnidade } from '@/features/rede/UsarEmOutraUnidade'
import { useVinculoDeRede } from '@/features/rede/plano-rede-api'
import { formatBRL } from '@/lib/format'
import { QueryError } from '@/components/shared/QueryError'

const emptyCard = {
  number: '', holderName: '', expiry: '', ccv: '', postalCode: '', addressNumber: '',
}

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

export function SubscriptionManagementPage() {
  const navigate = useNavigate()
  const online = useOnline()
  const { data: subscriptions = [], isLoading: loadingSubscriptions } = useAssinantes()
  const { data: cards = [], isLoading: loadingCards } = useCustomerCards()
  const addCard = useAddCustomerCard()
  const makeDefault = useMakeDefaultCard()
  const changeCard = useChangeSubscriptionCard()
  const removeCard = useRemoveCustomerCard()
  const cancelMembership = useCancelMembership()
  const subscription = subscriptions.find((item) => item.status !== 'cancelado')
  // Plano de outra unidade da rede vinculado a esta conta: não oferece plano local junto.
  const { data: rede, isSuccess: redeConhecida, isFetching: buscandoRede, isFetchedAfterMount: redeConferida, error: erroRede, refetch: refetchRede } = useVinculoDeRede()
  const verificandoRede = buscandoRede || !redeConhecida || !redeConferida || typeof rede?.impedePlanoLocal !== 'boolean'
  const temPlanoDeRede = rede?.impedePlanoLocal === true
  const [showCardForm, setShowCardForm] = useState(false)
  const [confirmCancel, setConfirmCancel] = useState(false)
  const [form, setForm] = useState(emptyCard)
  const [cvvEmFoco, setCvvEmFoco] = useState(false)

  function submitCard(event: React.FormEvent) {
    event.preventDefault()
    if (verificandoRede || !online) return
    const [month, year] = form.expiry.split('/')
    if (!month || year?.length !== 2) {
      toast.error('Informe uma validade no formato MM/AA.')
      return
    }
    addCard.mutate({
      number: form.number.replace(/\D/g, ''),
      holderName: form.holderName.trim(),
      expiryMonth: Number(month),
      expiryYear: 2000 + Number(year),
      ccv: form.ccv,
      postalCode: form.postalCode.replace(/\D/g, ''),
      addressNumber: form.addressNumber.trim(),
    }, {
      onSuccess: () => {
        toast.success('Cartão adicionado com segurança.')
        setForm(emptyCard)
        setShowCardForm(false)
      },
    })
  }

  // Sem conexão, toda ação de assinatura/cartão fica bloqueada (nada é enfileirado).
  const busy = verificandoRede || addCard.isPending || makeDefault.isPending || changeCard.isPending || removeCard.isPending || cancelMembership.isPending || !online

  return (
    <div className="min-h-screen px-5 pb-10 pt-14">
      <div className="mb-6 flex items-center gap-3">
        <button onClick={() => navigate('/conta')} className="flex size-9 items-center justify-center rounded-xl border border-border text-foreground/80 hover:border-gold hover:text-gold">
          <ArrowLeft size={17} />
        </button>
        <div>
          <h1 className="text-base font-bold text-ink">Assinaturas e cartões</h1>
          <p className="text-[11.5px] text-muted-foreground">Gerencie seu plano e suas formas de pagamento</p>
        </div>
      </div>

      {erroRede ? <QueryError error={erroRede} onRetry={() => refetchRede()} /> : verificandoRede && (
        <p role="status" className="mb-4 text-xs text-muted-foreground">Verificando plano de outra unidade…</p>
      )}

      <section className="mb-4 rounded-2xl border border-border bg-surface-2 p-4">
        <div className="mb-3 flex items-center justify-between">
          <h2 className="text-[13.5px] font-bold">Minha assinatura</h2>
          {subscription && (
            <span className={`rounded-full px-2.5 py-1 text-[10px] font-bold uppercase ${subscription.status === 'ativo' ? 'bg-green/10 text-green-soft' : 'bg-red/10 text-red-soft'}`}>
              {subscription.status}
            </span>
          )}
        </div>

        {loadingSubscriptions ? (
          <div className="flex items-center gap-2 py-5 text-xs text-muted-foreground"><LoaderCircle className="animate-spin" size={15} /> Carregando plano…</div>
        ) : subscription ? (
          <div>
            <div className="rounded-xl border border-gold/25 bg-gold-soft p-3.5">
              <div className="font-display text-lg text-ink-gold">{subscription.planoNome}</div>
              {subscription.contractedPrice != null && (
                <div className="mt-2 flex justify-between text-xs">
                  <span className="text-muted-foreground">Valor contratado</span>
                  <span className="font-semibold">
                    {formatBRL(subscription.contractedPrice)} / {subscription.billingCycle ?? 'mensal'}
                  </span>
                </div>
              )}
              <div className="mt-2 flex justify-between text-xs">
                <span className="text-muted-foreground">Próxima cobrança</span>
                <span className="font-semibold">{subscription.proximaCobranca || subscription.nextDueDate || '—'}</span>
              </div>
              <div className="mt-1.5 flex justify-between text-xs">
                <span className="text-muted-foreground">Forma de pagamento</span>
                <span className="font-semibold">
                  {subscription.paymentMethod ? `${subscription.paymentMethod.brand} •••• ${subscription.paymentMethod.lastFour}` : 'Não informada'}
                </span>
              </div>
            </div>

            {!confirmCancel ? (
              <button onClick={() => setConfirmCancel(true)} className="mt-3 text-xs font-semibold text-red-soft hover:underline">
                Cancelar assinatura
              </button>
            ) : (
              <div className="mt-3 rounded-xl border border-red/30 bg-red/8 p-3">
                <p className="text-xs leading-relaxed text-foreground/80">A recorrência será encerrada e novas cobranças não serão geradas.</p>
                <div className="mt-2 flex gap-2">
                  <button onClick={() => setConfirmCancel(false)} className="flex-1 rounded-lg border border-border py-2 text-xs font-semibold">Voltar</button>
                  <button
                    disabled={cancelMembership.isPending || !online}
                    onClick={() => cancelMembership.mutate(subscription.id, {
                      onSuccess: () => { toast.success('Assinatura cancelada.'); setConfirmCancel(false) },
                    })}
                    className="flex-1 rounded-lg bg-red py-2 text-xs font-bold text-white disabled:opacity-60"
                  >
                    {cancelMembership.isPending ? 'Cancelando…' : 'Confirmar cancelamento'}
                  </button>
                </div>
              </div>
            )}
          </div>
        ) : (
          temPlanoDeRede ? (
            <div className="py-3 text-center">
              <p className="text-sm font-semibold">Nenhum plano desta unidade</p>
              <p className="mt-1 text-xs leading-relaxed text-muted-foreground">
                Você usa o plano de outra unidade da rede (abaixo). Não é possível ter um plano desta unidade ao mesmo tempo.
              </p>
            </div>
          ) : (
            <div className="py-4 text-center">
              <p className="text-sm font-semibold">Você não possui um plano ativo</p>
              <p className="mt-1 text-xs text-muted-foreground">Escolha um plano na página inicial para começar.</p>
              <button disabled={verificandoRede} onClick={() => navigate('/')} className="mt-3 rounded-lg bg-gold px-4 py-2 text-xs font-bold text-primary-foreground disabled:opacity-60">Ver planos</button>
            </div>
          )
        )}
      </section>

      <UsarEmOutraUnidade />
      {redeConhecida && redeConferida && <PlanoDeOutraUnidade />}

      <section className="rounded-2xl border border-border bg-surface-2 p-4">
        <div className="mb-3 flex items-center justify-between">
          <div>
            <h2 className="text-[13.5px] font-bold">Meus cartões</h2>
            <p className="mt-0.5 text-[10.5px] text-muted-foreground">Somente os dados finais são exibidos</p>
          </div>
          <button disabled={busy} onClick={() => setShowCardForm((value) => !value)} className="flex items-center gap-1 rounded-lg border border-gold/40 px-2.5 py-1.5 text-[11px] font-bold text-gold hover:bg-gold-soft">
            <Plus size={13} /> Adicionar
          </button>
        </div>

        {showCardForm && !verificandoRede && (
          <form onSubmit={submitCard} className="mb-4 rounded-xl border border-gold/25 bg-background/40 p-3.5">
            <div className="mb-3 flex items-center gap-2 text-xs font-semibold text-ink-gold"><ShieldCheck size={15} /> Novo cartão seguro</div>
            <CartaoVisual numero={form.number} nome={form.holderName} validade={form.expiry} cvv={form.ccv} verso={cvvEmFoco} className="mb-4" />
            <label className="mb-1 block text-[11px] text-muted-foreground" htmlFor="wallet-card-number">Número do cartão</label>
            <input id="wallet-card-number" required value={form.number} onChange={(e) => setForm((f) => ({ ...f, number: formatNumber(e.target.value) }))} inputMode="numeric" autoComplete="cc-number" maxLength={19} placeholder="0000 0000 0000 0000" className="w-full rounded-lg border border-border bg-surface-3 px-3 py-2.5 text-sm outline-none focus:border-gold" />
            <label className="mb-1 mt-2.5 block text-[11px] text-muted-foreground" htmlFor="wallet-holder">Nome impresso</label>
            <input id="wallet-holder" required value={form.holderName} onChange={(e) => setForm((f) => ({ ...f, holderName: e.target.value.toUpperCase() }))} autoComplete="cc-name" className="w-full rounded-lg border border-border bg-surface-3 px-3 py-2.5 text-sm uppercase outline-none focus:border-gold" />
            <div className="mt-2.5 grid grid-cols-2 gap-2.5">
              <div><label className="mb-1 block text-[11px] text-muted-foreground" htmlFor="wallet-expiry">Validade</label><input id="wallet-expiry" required value={form.expiry} onChange={(e) => setForm((f) => ({ ...f, expiry: formatExpiry(e.target.value) }))} inputMode="numeric" maxLength={5} placeholder="MM/AA" className="w-full rounded-lg border border-border bg-surface-3 px-3 py-2.5 text-sm outline-none focus:border-gold" /></div>
              <div><label className="mb-1 block text-[11px] text-muted-foreground" htmlFor="wallet-cvv">CVV</label><input id="wallet-cvv" required value={form.ccv} onChange={(e) => setForm((f) => ({ ...f, ccv: e.target.value.replace(/\D/g, '').slice(0, 4) }))} onFocus={() => setCvvEmFoco(true)} onBlur={() => setCvvEmFoco(false)} inputMode="numeric" maxLength={4} placeholder="•••" className="w-full rounded-lg border border-border bg-surface-3 px-3 py-2.5 text-sm outline-none focus:border-gold" /></div>
            </div>
            <div className="mt-2.5 grid grid-cols-[1fr_0.65fr] gap-2.5">
              <div><label className="mb-1 block text-[11px] text-muted-foreground" htmlFor="wallet-postal">CEP</label><input id="wallet-postal" required value={form.postalCode} onChange={(e) => setForm((f) => ({ ...f, postalCode: formatPostalCode(e.target.value) }))} inputMode="numeric" maxLength={9} placeholder="00000-000" className="w-full rounded-lg border border-border bg-surface-3 px-3 py-2.5 text-sm outline-none focus:border-gold" /></div>
              <div><label className="mb-1 block text-[11px] text-muted-foreground" htmlFor="wallet-address-number">Número</label><input id="wallet-address-number" required value={form.addressNumber} onChange={(e) => setForm((f) => ({ ...f, addressNumber: e.target.value.slice(0, 20) }))} maxLength={20} className="w-full rounded-lg border border-border bg-surface-3 px-3 py-2.5 text-sm outline-none focus:border-gold" /></div>
            </div>
            <button disabled={busy} type="submit" className="mt-3 w-full rounded-lg bg-gold py-2.5 text-xs font-bold text-primary-foreground disabled:opacity-60">
              {addCard.isPending ? 'Validando cartão…' : 'Salvar cartão'}
            </button>
          </form>
        )}

        {loadingCards ? (
          <div className="flex items-center gap-2 py-4 text-xs text-muted-foreground"><LoaderCircle className="animate-spin" size={15} /> Carregando cartões…</div>
        ) : cards.length === 0 ? (
          <div className="rounded-xl border border-dashed border-border py-5 text-center text-xs text-muted-foreground">Nenhum cartão cadastrado.</div>
        ) : (
          <div className="space-y-2.5">
            {cards.map((card) => {
              const inUse = subscription?.paymentMethod?.id === card.id
              return (
                <div key={card.id} className={`rounded-xl border p-3 ${inUse ? 'border-gold/50 bg-gold-soft' : 'border-border bg-surface-3/60'}`}>
                  <div className="flex items-center gap-3">
                    <div className="flex size-9 items-center justify-center rounded-lg bg-background text-gold"><CreditCard size={18} /></div>
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-1.5 text-xs font-bold">{card.brand} •••• {card.lastFour} {inUse && <span className="text-[9px] text-gold">EM USO</span>}</div>
                      <div className="mt-0.5 text-[10.5px] text-muted-foreground">Validade {String(card.expiryMonth).padStart(2, '0')}/{String(card.expiryYear).slice(-2)} · {card.holderName}</div>
                    </div>
                    {card.isDefault && <Check size={15} className="text-green-soft" />}
                  </div>
                  <div className="mt-2.5 flex flex-wrap gap-2 pl-12">
                    {!card.isDefault && <button disabled={busy} onClick={() => makeDefault.mutate(card.id)} className="text-[10.5px] font-semibold text-gold hover:underline">Tornar padrão</button>}
                    {subscription && !inUse && <button disabled={busy} onClick={() => changeCard.mutate({ subscriptionId: subscription.id, cardId: card.id }, { onSuccess: () => toast.success('Cartão da assinatura atualizado.') })} className="text-[10.5px] font-semibold text-gold hover:underline">Usar nesta assinatura</button>}
                    {!inUse && <button aria-label={`Remover cartão final ${card.lastFour}`} disabled={busy} onClick={() => removeCard.mutate(card.id, { onSuccess: () => toast.success('Cartão removido.') })} className="flex items-center gap-1 text-[10.5px] font-semibold text-red-soft hover:underline"><Trash2 size={11} /> Remover</button>}
                  </div>
                </div>
              )
            })}
          </div>
        )}
      </section>
    </div>
  )
}
