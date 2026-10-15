import { useState, type ReactNode } from 'react'
import { motion, useReducedMotion } from 'framer-motion'
import { AlertTriangle, Barcode, ChevronLeft, ChevronRight, CreditCard, FileText, Loader2, QrCode, Receipt, UserRound } from 'lucide-react'
import { PageHeader } from '@/components/shared/PageHeader'
import { QueryError } from '@/components/shared/QueryError'
import { EmptyState } from '@/components/shared/EmptyState'
import { Button } from '@/components/ui/button'
import { cn } from '@/lib/utils'
import { toast } from 'sonner'
import { useBillingOverview, useCancelScheduledPlan, useInvoices, type BillingOverview, type Invoice } from './api'
import { DadosCobrancaDialog } from './DadosCobrancaDialog'
import { FaturaDialog } from './FaturaDialog'
import { FormaPagamentoDialog } from './FormaPagamentoDialog'
import { TrocarPlanoDialog } from './TrocarPlanoDialog'
import { aberta, formatarData, formatarValor, mensagemRestricao, mensagemRestricaoDaRede, rotuloForma, STATUS_ASSINATURA, statusExibido } from './rotulos'

const ICONE_FORMA = { PIX: QrCode, BOLETO: Barcode, CREDIT_CARD: CreditCard } as const

function Cartao({ titulo, icone: Icone, acao, children, atraso = 0 }: { titulo: string; icone: typeof Receipt; acao?: ReactNode; children: ReactNode; atraso?: number }) {
  const reduzir = useReducedMotion()
  return (
    <motion.section
      initial={reduzir ? false : { opacity: 0, y: 8 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.25, delay: reduzir ? 0 : atraso }}
      className="flex flex-col rounded-2xl border border-border bg-surface-1 p-4.5"
      aria-label={titulo}
    >
      <div className="mb-3 flex items-center justify-between gap-2">
        <h2 className="flex items-center gap-2 text-[13px] font-semibold tracking-wide text-muted-foreground uppercase">
          <Icone className="size-4 text-gold" strokeWidth={1.8} /> {titulo}
        </h2>
        {acao}
      </div>
      {children}
    </motion.section>
  )
}

function Item({ rotulo, children }: { rotulo: string; children: ReactNode }) {
  return (
    <div className="flex items-baseline justify-between gap-3 py-1.5 text-[13px]">
      <span className="text-muted-foreground">{rotulo}</span>
      <span className="text-right text-ink">{children}</span>
    </div>
  )
}

function Pill({ classe, children }: { classe: string; children: ReactNode }) {
  return <span className={cn('inline-flex rounded-full px-2.5 py-0.5 text-[11.5px] font-semibold', classe)}>{children}</span>
}

function AvisoRestricao({ dados }: { dados: BillingOverview }) {
  const reason = dados.restriction.reason
  if (!reason) return null
  const m = dados.coberta
    ? mensagemRestricaoDaRede(reason, dados.coberta.matrizNome)
    : mensagemRestricao(reason, dados.restriction.graceEndsAt, dados.subscription?.currentPeriodEnd)
  return (
    <div
      role={m.grave ? 'alert' : 'status'}
      className={cn('mb-4 flex flex-wrap items-start gap-3 rounded-2xl border p-4', m.grave ? 'border-red/40 bg-red/5' : 'border-gold/40 bg-gold/5')}
    >
      <AlertTriangle className={cn('mt-0.5 size-5 flex-none', m.grave ? 'text-red-soft' : 'text-gold')} />
      <div className="min-w-0 flex-1">
        <div className="text-[14px] font-semibold text-ink">{m.titulo}</div>
        <div className="text-[13px] text-foreground/80">{m.texto}</div>
      </div>
    </div>
  )
}

function Historico({ onAbrir }: { onAbrir: (id: string) => void }) {
  const [pagina, setPagina] = useState(1)
  const { data, isLoading, error, refetch, isPlaceholderData } = useInvoices(pagina)

  if (isLoading) {
    return (
      <div className="flex items-center gap-2 py-8 text-sm text-muted-foreground" role="status">
        <Loader2 className="size-4 animate-spin" /> Carregando faturas…
      </div>
    )
  }
  if (error) return <QueryError error={error} onRetry={() => void refetch()} />
  if (!data || data.data.length === 0) {
    return <EmptyState icon={FileText} title="Nenhuma fatura ainda" description="As mensalidades aparecem aqui assim que forem emitidas." />
  }

  const linha = (f: Invoice) => {
    const st = statusExibido(f)
    return { st, periodo: f.periodStart ? `${formatarData(f.periodStart)} – ${formatarData(f.periodEnd)}` : '—' }
  }

  return (
    <div aria-busy={isPlaceholderData || undefined} className={cn('transition-opacity', isPlaceholderData && 'opacity-60')}>
      {/* Tabela (tablet/desktop) */}
      <div className="hidden overflow-x-auto rounded-xl border border-border md:block">
        <table className="w-full text-[13px]">
          <thead className="bg-surface-3 text-left text-[11.5px] tracking-wide text-muted-foreground uppercase">
            <tr>
              <th className="px-3 py-2.5 font-semibold">Vencimento</th>
              <th className="px-3 py-2.5 font-semibold">Período</th>
              <th className="px-3 py-2.5 font-semibold">Plano</th>
              <th className="px-3 py-2.5 text-right font-semibold">Valor</th>
              <th className="px-3 py-2.5 font-semibold">Emitida via</th>
              <th className="px-3 py-2.5 font-semibold">Pago via</th>
              <th className="px-3 py-2.5 font-semibold">Pagamento</th>
              <th className="px-3 py-2.5 font-semibold">Status</th>
              <th className="px-3 py-2.5"><span className="sr-only">Ações</span></th>
            </tr>
          </thead>
          <tbody>
            {data.data.map((f) => {
              const { st, periodo } = linha(f)
              return (
                <tr key={f.id} className="border-t border-border/70 hover:bg-highlight-soft">
                  <td className="px-3 py-2.5">{formatarData(f.dueAt)}</td>
                  <td className="px-3 py-2.5 text-muted-foreground">{periodo}</td>
                  <td className="px-3 py-2.5">
                    {f.purpose === 'extra' ? (
                      <span>
                        {f.description ?? 'Cobrança extra'}
                        <span className="ml-1.5 text-[11px] text-muted-2">(avulsa)</span>
                      </span>
                    ) : (
                      <>
                        {f.planName ?? '—'}
                        {f.currentContract === false && <span className="ml-1.5 text-[11px] text-muted-2">(anterior)</span>}
                      </>
                    )}
                  </td>
                  <td className="px-3 py-2.5 text-right font-semibold text-ink">{formatarValor(f.amount)}</td>
                  <td className="px-3 py-2.5 text-muted-foreground">{rotuloForma(f.issuedMethod)}</td>
                  <td className="px-3 py-2.5">
                    {f.status === 'paid' ? (
                      <span className="text-ink">
                        {rotuloForma(f.paidMethod)}
                        {f.paidCard && <span className="ml-1 text-[11.5px] text-muted-foreground">•••• {f.paidCard.last4}</span>}
                      </span>
                    ) : (
                      <span className="text-muted-2">—</span>
                    )}
                  </td>
                  <td className="px-3 py-2.5 text-muted-foreground">{formatarData(f.paidAt)}</td>
                  <td className="px-3 py-2.5"><Pill classe={st.classe}>{st.label}</Pill></td>
                  <td className="px-3 py-2.5 text-right">
                    <Button size="sm" variant={aberta(f) ? 'default' : 'ghost'} className={aberta(f) ? 'bg-gold text-primary-foreground hover:bg-gold-hover' : undefined} onClick={() => onAbrir(f.id)}>
                      {aberta(f) ? 'Escolher como pagar' : 'Detalhes'}
                    </Button>
                  </td>
                </tr>
              )
            })}
          </tbody>
        </table>
      </div>

      {/* Cartões (celular) */}
      <ul className="flex flex-col gap-2.5 md:hidden">
        {data.data.map((f) => {
          const { st, periodo } = linha(f)
          return (
            <li key={f.id}>
              <button
                type="button"
                onClick={() => onAbrir(f.id)}
                className="w-full rounded-xl border border-border bg-surface-1 p-3.5 text-left transition-colors hover:border-foreground/30"
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="font-semibold text-ink">{formatarValor(f.amount)}</span>
                  <Pill classe={st.classe}>{st.label}</Pill>
                </div>
                <div className="mt-1 text-[12.5px] text-muted-foreground">
                  Vence {formatarData(f.dueAt)} · {f.purpose === 'extra' ? `${f.description ?? 'Cobrança extra'} (avulsa)` : (f.planName ?? 'Plano')}
                  {f.purpose !== 'extra' && f.currentContract === false && ' (anterior)'}
                </div>
                <div className="mt-0.5 text-[12px] text-muted-2">
                  {periodo !== '—' && <>Período {periodo} · </>}
                  {f.status === 'paid' ? `Pago via ${rotuloForma(f.paidMethod)}${f.paidCard ? ` •••• ${f.paidCard.last4}` : ''}` : `Emitida via ${rotuloForma(f.issuedMethod)}`}
                </div>
                {aberta(f) && <div className="mt-2 text-[12.5px] font-semibold text-gold">Escolher como pagar →</div>}
              </button>
            </li>
          )
        })}
      </ul>

      {data.meta.lastPage > 1 && (
        <nav aria-label="Paginação das faturas" className="mt-3 flex items-center justify-between gap-2 text-[12.5px] text-muted-foreground">
          <span>
            Página {data.meta.currentPage} de {data.meta.lastPage} · {data.meta.total} faturas
          </span>
          <div className="flex gap-1.5">
            <Button size="sm" variant="outline" disabled={pagina <= 1 || isPlaceholderData} onClick={() => setPagina((p) => Math.max(1, p - 1))} aria-label="Página anterior">
              <ChevronLeft className="size-4" />
            </Button>
            <Button size="sm" variant="outline" disabled={pagina >= data.meta.lastPage || isPlaceholderData} onClick={() => setPagina((p) => p + 1)} aria-label="Próxima página">
              <ChevronRight className="size-4" />
            </Button>
          </div>
        </nav>
      )}
    </div>
  )
}

/**
 * Faturas da mensalidade barbearia → plataforma (somente o dono). Também é a
 * única área disponível quando o painel está restrito por inadimplência.
 */
export function FaturasPage() {
  const { data, isLoading, error, refetch } = useBillingOverview()
  const [faturaAberta, setFaturaAberta] = useState<string | null>(null)
  const [formaAberta, setFormaAberta] = useState(false)
  const [dadosAberto, setDadosAberto] = useState(false)
  const [planoAberto, setPlanoAberto] = useState(false)
  const cancelarTroca = useCancelScheduledPlan()

  if (isLoading) {
    return (
      <div className="flex items-center justify-center gap-2 py-24 text-sm text-muted-foreground" role="status">
        <Loader2 className="size-4 animate-spin" /> Carregando faturas…
      </div>
    )
  }
  if (error || !data) return <QueryError error={error} onRetry={() => void refetch()} />

  const sub = data.subscription
  const plano = data.plan
  const coberta = data.coberta ?? null
  // Filial coberta: a forma de pagamento da mensalidade fica com a matriz.
  const pago = !coberta && !!plano && !plano.free
  const IconeForma = ICONE_FORMA[data.paymentMethod.preferred]

  return (
    <div className="mx-auto max-w-6xl">
      <PageHeader title="Faturas" subtitle="Mensalidade da plataforma, forma de pagamento e histórico de cobranças." />

      {coberta && (
        <div role="status" className="mb-4 rounded-2xl border border-gold/40 bg-gold/5 p-4 text-[13px] text-foreground/90">
          Esta unidade é paga pela matriz <b className="text-ink">{coberta.matrizNome ?? 'da rede'}</b>. A mensalidade e as faturas ficam no painel da matriz.
        </div>
      )}
      <AvisoRestricao dados={data} />

      {pago && sub?.setupIssue === 'missing_billing_data' && (
        <div role="status" className="mb-4 flex flex-wrap items-center gap-3 rounded-2xl border border-gold/40 bg-gold/5 p-4 text-[13px]">
          <span className="min-w-0 flex-1">Complete os dados de cobrança para ativarmos a cobrança recorrente da mensalidade. Nada é cobrado antes do vencimento.</span>
          <Button size="sm" variant="outline" onClick={() => setDadosAberto(true)}>Completar dados</Button>
        </div>
      )}
      {pago && sub?.setupIssue === 'provider_error' && (
        <div role="status" className="mb-4 rounded-2xl border border-border bg-surface-1 p-4 text-[13px] text-muted-foreground">
          Estamos concluindo a configuração da cobrança com o provedor de pagamento. Isso é automático — não é preciso fazer nada agora.
        </div>
      )}

      <div className="mb-6 grid gap-4 lg:grid-cols-3">
        <Cartao
          titulo="Assinatura"
          icone={Receipt}
          acao={sub ? <Button size="sm" variant="outline" onClick={() => setPlanoAberto(true)}>Trocar plano</Button> : undefined}
        >
          {coberta ? (
            <div>
              {plano && <div className="font-display text-xl text-ink">{plano.nome}</div>}
              <p className="text-[12.5px] text-muted-foreground">Plano da rede, pago pela matriz {coberta.matrizNome ?? ''}.</p>
            </div>
          ) : sub && plano ? (
            <div className="divide-y divide-border/50">
              <div className="flex items-center justify-between gap-2 pb-2.5">
                <div>
                  <div className="font-display text-xl text-ink">{plano.nome}</div>
                  <div className="text-[12.5px] text-muted-foreground">
                    {plano.free
                      ? 'Plano gratuito — sem cobrança'
                      : `${formatarValor(plano.valorCobrado ?? plano.preco)} / ${plano.billingInterval === 'yearly' ? 'ano' : 'mês'}${plano.valorCombinado ? ' · valor combinado com a AW Code' : ''}`}
                  </div>
                </div>
                <Pill classe={STATUS_ASSINATURA[sub.status].classe}>{STATUS_ASSINATURA[sub.status].label}</Pill>
              </div>
              <div className="pt-1.5">
                {sub.trialEndsAt && sub.status === 'trialing' && <Item rotulo="Teste grátis até">{formatarData(sub.trialEndsAt)}</Item>}
                {pago && <Item rotulo="Próximo vencimento">{formatarData(sub.nextDueAt)}</Item>}
                {sub.currentPeriodEnd && sub.status !== 'trialing' && <Item rotulo="Período atual até">{formatarData(sub.currentPeriodEnd)}</Item>}
                {sub.gracePeriodEndsAt && sub.status === 'past_due' && <Item rotulo="Tolerância até">{formatarData(sub.gracePeriodEndsAt)}</Item>}
              </div>
              {(data.unidadesCobertas?.length ?? 0) > 0 && (
                <p className="pt-2 text-[12.5px] text-muted-foreground">
                  Também cobre: <span className="text-ink">{data.unidadesCobertas?.join(', ')}</span>
                </p>
              )}
              {sub.scheduledChange && (
                <div role="status" className="mt-2 rounded-xl border border-gold/40 bg-gold/5 p-3 text-[12.5px] text-foreground/90">
                  Troca para o plano <b className="text-ink">{sub.scheduledChange.planName}</b> agendada para{' '}
                  {formatarData(sub.scheduledChange.effectiveAt)}. Até lá, tudo do {plano.nome} continua valendo.
                  <Button
                    size="sm"
                    variant="outline"
                    className="mt-2"
                    disabled={cancelarTroca.isPending}
                    onClick={() => cancelarTroca.mutate(undefined, { onSuccess: () => toast.success(`Troca cancelada: você continua no ${plano.nome}.`) })}
                  >
                    Manter o {plano.nome}
                  </Button>
                </div>
              )}
            </div>
          ) : (
            <p className="text-[13px] text-muted-foreground">Sua barbearia não tem assinatura de plataforma registrada.</p>
          )}
        </Cartao>

        <Cartao
          titulo="Forma de pagamento"
          icone={CreditCard}
          atraso={0.05}
          acao={pago ? <Button size="sm" variant="outline" onClick={() => setFormaAberta(true)}>Alterar</Button> : undefined}
        >
          {pago ? (
            <div>
              <div className="flex items-center gap-2.5">
                <span className="flex size-9 items-center justify-center rounded-lg border border-gold/50 text-gold">
                  <IconeForma className="size-4" />
                </span>
                <div>
                  <div className="text-[14px] font-semibold text-ink">{rotuloForma(data.paymentMethod.preferred)}</div>
                  <div className="text-[12px] text-muted-foreground">Usada nas próximas mensalidades</div>
                </div>
              </div>
              {data.paymentMethod.card && (
                <p className="mt-3 text-[12.5px] text-muted-foreground">
                  Cartão salvo: <span className="text-ink">{data.paymentMethod.card.brand ?? 'Cartão'} •••• {data.paymentMethod.card.last4}</span>
                  {data.paymentMethod.preferred !== 'CREDIT_CARD' && ' (não é usado enquanto a forma escolhida for outra)'}
                  {data.paymentMethod.authorizedAt && data.paymentMethod.preferred === 'CREDIT_CARD' && ` · autorizado em ${formatarData(data.paymentMethod.authorizedAt)}`}
                </p>
              )}
              {data.paymentMethod.preferred === 'CREDIT_CARD' && !data.paymentMethod.card && (
                <p className="mt-3 text-[12.5px] text-gold">Cadastre o cartão para ativar a cobrança automática.</p>
              )}
            </div>
          ) : (
            <p className="text-[13px] text-muted-foreground">{coberta ? 'A mensalidade é paga pela matriz.' : 'Não há cobrança no plano atual.'}</p>
          )}
        </Cartao>

        <Cartao
          titulo="Dados de cobrança"
          icone={UserRound}
          atraso={0.1}
          acao={<Button size="sm" variant="outline" onClick={() => setDadosAberto(true)}>{data.billingProfile.complete ? 'Editar' : 'Completar'}</Button>}
        >
          {data.billingProfile.name ? (
            <div>
              <Item rotulo="Responsável">{data.billingProfile.name}</Item>
              <Item rotulo="CPF/CNPJ">{data.billingProfile.document ?? '—'}</Item>
              <Item rotulo="E-mail">{data.billingProfile.email ?? '—'}</Item>
            </div>
          ) : (
            <p className="text-[13px] text-muted-foreground">Ainda não informados.</p>
          )}
          {!data.billingProfile.complete && (
            <p className="mt-2 text-[12px] text-gold">Necessários para emitir as cobranças e usar cartão.</p>
          )}
        </Cartao>
      </div>

      <section aria-labelledby="historico-titulo">
        <h2 id="historico-titulo" className="mb-3 font-display text-lg text-ink">Histórico de faturas</h2>
        <Historico onAbrir={setFaturaAberta} />
      </section>

      <FaturaDialog faturaId={faturaAberta} onOpenChange={(v) => !v && setFaturaAberta(null)} formaPagamento={data.paymentMethod} />
      <FormaPagamentoDialog
        open={formaAberta}
        onOpenChange={setFormaAberta}
        atual={data.paymentMethod}
        perfil={data.billingProfile}
        onCompletarDados={() => {
          setFormaAberta(false)
          setDadosAberto(true)
        }}
      />
      <DadosCobrancaDialog open={dadosAberto} onOpenChange={setDadosAberto} perfil={data.billingProfile} />
      <TrocarPlanoDialog
        open={planoAberto}
        onOpenChange={setPlanoAberto}
        onCompletarDados={() => {
          setPlanoAberto(false)
          setDadosAberto(true)
        }}
      />
    </div>
  )
}
