import { useState } from 'react'
import { toast } from 'sonner'
import { CheckCircle2, CreditCard, Landmark, Lightbulb, MessageCircle, PlugZap, QrCode, Repeat, Send, TriangleAlert, Wallet } from 'lucide-react'
import { AvisoAlteracoesNaoSalvas } from '@/components/shared/AvisoAlteracoesNaoSalvas'
import { Button } from '@/components/ui/button'
import { cn } from '@/lib/utils'
import { ConectarAsaasDialog } from './ConectarAsaasDialog'
import {
  usePaymentSettings,
  useUpdatePaymentAccount,
  useUpdatePaymentSettings,
  useWhatsAppSettings,
  useUpdateWhatsAppSettings,
  type PaymentSettings,
  type WhatsAppSettings,
} from './api'
import { BarraDeAcoes, ItemResumo, LayoutConfig, LinhaAlternar, NotaConfig, OpcaoCartao, PassosConfig, ResumoConfig, SecaoConfig, SeloConfig } from './ui'

type Politica = PaymentSettings['membershipPlanChangePolicy']

/** O que foi mexido e ainda não salvo (ausente = igual ao servidor). */
interface Rascunho {
  pix?: boolean
  cartao?: boolean
  onlinePaymentEnabled?: boolean
  membershipPlanChangePolicy?: Politica
  modoWhatsapp?: WhatsAppSettings['mode']
}

function formasAceitas(pix: boolean, cartao: boolean): string {
  if (pix && cartao) return 'PIX e cartão'
  if (pix) return 'Só PIX'
  if (cartao) return 'Só cartão'
  return 'Nenhuma'
}

/**
 * Integrações: WhatsApp (envio automático), conta Asaas e formas de pagamento
 * online, e a política de reajuste dos planos. Conectar/trocar a conta é um
 * fluxo à parte (diálogo); os interruptores ficam num rascunho salvo de uma
 * vez em "Salvar configurações": primeiro a conta, depois o pagamento online e,
 * por último, o WhatsApp.
 */
export function IntegracoesTab() {
  const { data: pagamento } = usePaymentSettings()
  const { data: whatsapp } = useWhatsAppSettings()
  const salvarPagamento = useUpdatePaymentSettings()
  const salvarWhatsapp = useUpdateWhatsAppSettings()
  const salvarConta = useUpdatePaymentAccount()
  const [conectarAberto, setConectarAberto] = useState(false)
  const [rascunho, setRascunho] = useState<Rascunho>({})
  const salvando = salvarPagamento.isPending || salvarWhatsapp.isPending || salvarConta.isPending

  const limiteWhatsAppAtingido =
    !!whatsapp && whatsapp.mode !== 'tenant' && whatsapp.usage.limit != null && whatsapp.usage.used >= whatsapp.usage.limit
  // Campo ausente (backend antigo) = sem restrição de plano.
  const planoPermite = pagamento?.onlinePaymentAllowedByPlan !== false
  const conta = pagamento?.account ?? null
  // Número próprio só aparece quando a AW Code já ligou uma conta à barbearia
  // (ou ela já usa): ainda não há como o dono conectar o número sozinho.
  const mostrarNumeroProprio = whatsapp?.mode === 'tenant' || whatsapp?.account?.status === 'active'

  // Valores na tela: o rascunho por cima do que o servidor tem.
  const pix = rascunho.pix ?? !!conta?.pix
  const cartao = rascunho.cartao ?? !!conta?.cartao
  const cobrarOnline = rascunho.onlinePaymentEnabled ?? !!pagamento?.onlinePaymentEnabled
  const politica: Politica = rascunho.membershipPlanChangePolicy ?? pagamento?.membershipPlanChangePolicy ?? 'preserve_existing'
  const modoWhatsapp = rascunho.modoWhatsapp ?? whatsapp?.mode ?? 'platform'

  const mudouConta = (rascunho.pix !== undefined && rascunho.pix !== !!conta?.pix) || (rascunho.cartao !== undefined && rascunho.cartao !== !!conta?.cartao)
  const mudouPagamento =
    (rascunho.onlinePaymentEnabled !== undefined && rascunho.onlinePaymentEnabled !== !!pagamento?.onlinePaymentEnabled) ||
    (rascunho.membershipPlanChangePolicy !== undefined && rascunho.membershipPlanChangePolicy !== pagamento?.membershipPlanChangePolicy)
  const mudouWhatsapp = rascunho.modoWhatsapp !== undefined && rascunho.modoWhatsapp !== whatsapp?.mode
  const alterado = mudouConta || mudouPagamento || mudouWhatsapp

  function mudar(patch: Rascunho) {
    setRascunho((atual) => ({ ...atual, ...patch }))
  }

  function limpar(...campos: (keyof Rascunho)[]) {
    setRascunho((atual) => {
      const proximo = { ...atual }
      for (const c of campos) delete proximo[c]
      return proximo
    })
  }

  // Cada etapa que dá certo sai do rascunho; a que falha volta ao valor do
  // servidor (a mensagem vem do aviso global) e as seguintes ficam para tentar de novo.
  async function onSalvar() {
    if (!alterado || salvando) return
    try {
      if (mudouConta) {
        try {
          await salvarConta.mutateAsync({
            ...(rascunho.pix !== undefined && rascunho.pix !== !!conta?.pix ? { pix: rascunho.pix } : {}),
            ...(rascunho.cartao !== undefined && rascunho.cartao !== !!conta?.cartao ? { cartao: rascunho.cartao } : {}),
          })
        } finally {
          limpar('pix', 'cartao')
        }
      }
      if (mudouPagamento) {
        try {
          await salvarPagamento.mutateAsync({
            ...(rascunho.onlinePaymentEnabled !== undefined && rascunho.onlinePaymentEnabled !== !!pagamento?.onlinePaymentEnabled
              ? { onlinePaymentEnabled: rascunho.onlinePaymentEnabled }
              : {}),
            ...(rascunho.membershipPlanChangePolicy !== undefined && rascunho.membershipPlanChangePolicy !== pagamento?.membershipPlanChangePolicy
              ? { membershipPlanChangePolicy: rascunho.membershipPlanChangePolicy }
              : {}),
          })
        } finally {
          limpar('onlinePaymentEnabled', 'membershipPlanChangePolicy')
        }
      }
      if (mudouWhatsapp && rascunho.modoWhatsapp) {
        try {
          await salvarWhatsapp.mutateAsync({ mode: rascunho.modoWhatsapp })
        } finally {
          limpar('modoWhatsapp')
        }
      }
      toast.success('Configurações de integração salvas')
    } catch {
      // Já tratado: o aviso global mostra o motivo da recusa.
    }
  }

  const usoPct =
    whatsapp && whatsapp.mode !== 'tenant' && whatsapp.usage.limit ? Math.min(100, Math.round((whatsapp.usage.used / whatsapp.usage.limit) * 100)) : null
  const seloWhatsapp = `${whatsapp?.configured ? 'ATIVO' : 'NÃO CONFIGURADO'} · ${whatsapp?.mode === 'tenant' ? 'NÚMERO PRÓPRIO' : 'CENTRAL DA PLATAFORMA'}`
  const semForma = planoPermite && !!conta && cobrarOnline && !pix && !cartao

  return (
    <div>
      <LayoutConfig
        resumo={
          <>
            <ResumoConfig icone={PlugZap} titulo="Resumo das integrações" descricao="O que está ligado agora na sua barbearia.">
              <ItemResumo
                icone={MessageCircle}
                rotulo="WhatsApp"
                valor={whatsapp?.configured ? 'Ativo' : 'Não configurado'}
                detalhe={modoWhatsapp === 'tenant' ? 'Pelo número da barbearia' : 'Pela central da plataforma'}
              />
              {whatsapp && (
                <ItemResumo
                  icone={Send}
                  rotulo="Mensagens no mês"
                  valor={whatsapp.mode !== 'tenant' && whatsapp.usage.limit != null ? `${whatsapp.usage.used} de ${whatsapp.usage.limit}` : `${whatsapp.usage.used}`}
                />
              )}
              <ItemResumo
                icone={Landmark}
                rotulo="Conta Asaas"
                valor={pagamento?.hasActiveAccount ? 'Conectada' : 'Não conectada'}
                detalhe={conta?.environment ? (conta.environment === 'production' ? 'Produção' : 'Ambiente de testes') : undefined}
              />
              <ItemResumo icone={Wallet} rotulo="Formas aceitas" valor={conta && planoPermite ? formasAceitas(pix, cartao) : '—'} />
              <ItemResumo icone={CreditCard} rotulo="Cobrança online" valor={planoPermite && cobrarOnline ? 'Ligada' : 'Desligada'} />
              <ItemResumo
                icone={Repeat}
                rotulo="Reajuste dos planos"
                valor={politica === 'update_existing' ? 'Atualiza assinantes' : 'Preserva assinantes'}
              />
            </ResumoConfig>
            <NotaConfig tom="atencao" titulo="Atenção">
              {semForma
                ? 'A cobrança online está ligada, mas nenhuma forma de pagamento está aceita. Ligue o PIX ou o cartão.'
                : 'A cobrança online só funciona com a conta Asaas conectada e ao menos uma forma aceita. Sem isso, o cliente paga na barbearia.'}
            </NotaConfig>
            <PassosConfig
              icone={Lightbulb}
              titulo="Como isso funciona?"
              passos={[
                { titulo: 'Conecte sua conta Asaas', texto: 'Cole a chave de API; o aviso automático dos pagamentos é configurado na hora.' },
                { titulo: 'Escolha as formas aceitas', texto: 'PIX, cartão ou os dois. O cartão também cobra as assinaturas dos planos.' },
                { titulo: 'Ligue a cobrança online', texto: 'O cliente paga ao agendar e o horário é confirmado quando o Asaas avisa.' },
              ]}
            />
          </>
        }
      >
        {/* WhatsApp */}
        <SecaoConfig
          id="integracao-whatsapp"
          icone={MessageCircle}
          tomIcone="verde"
          titulo="WhatsApp Business"
          // O selo mostra se o envio está ATIVO; o modo (central ou número
          // próprio) é só a origem. Antes, o modo central aparecia cinza e
          // parecia desligado, mesmo enviando normalmente.
          selo={<SeloConfig tom={whatsapp?.configured ? 'ok' : 'neutro'}>{seloWhatsapp}</SeloConfig>}
          descricao="Lembrete antes de cada horário, aviso quando a barbearia cancela e links de pagamento, enviados automaticamente."
        >
          <div className="space-y-3">
            {whatsapp && (
              <div className="rounded-xl border border-border bg-surface-1/50 p-3.5">
                <div className="flex flex-wrap items-center justify-between gap-2 text-[12.5px]">
                  <span className="text-muted-foreground">
                    Enviadas este mês: {whatsapp.usage.used}
                    {/* O limite do plano vale só para a conta central. */}
                    {whatsapp.mode !== 'tenant' && whatsapp.usage.limit != null ? ` / ${whatsapp.usage.limit}` : ''}
                  </span>
                  {whatsapp.recentErrors > 0 && <span className="text-red-soft">{whatsapp.recentErrors} falha(s) recente(s)</span>}
                </div>
                {usoPct !== null && (
                  <div
                    role="progressbar"
                    aria-label="Mensagens do plano usadas no mês"
                    aria-valuemin={0}
                    aria-valuemax={100}
                    aria-valuenow={usoPct}
                    className="mt-2 h-2 overflow-hidden rounded-full bg-surface-3"
                  >
                    <div
                      className={cn('h-full rounded-full transition-[width]', usoPct >= 100 ? 'bg-red' : usoPct >= 80 ? 'bg-amber' : 'bg-green')}
                      style={{ width: `${usoPct}%` }}
                    />
                  </div>
                )}
              </div>
            )}
            {limiteWhatsAppAtingido && (
              <div className="flex items-start gap-2 rounded-lg border border-red/40 bg-red/5 px-3 py-2.5 text-[12px] leading-relaxed text-red-soft">
                <TriangleAlert className="mt-0.5 size-4 flex-none" aria-hidden />
                <span>
                  Limite de mensagens do plano atingido. Lembretes e avisos não serão enviados até o próximo mês — altere o
                  plano para enviar mais.
                </span>
              </div>
            )}
            {mostrarNumeroProprio ? (
              <LinhaAlternar
                icone={Send}
                titulo="Usar meu próprio número"
                ariaLabel="Usar WhatsApp próprio"
                texto={
                  whatsapp && !whatsapp.canUseCustom
                    ? 'Enviar pelo número da barbearia (requer upgrade)'
                    : 'As mensagens saem pelo número da barbearia em vez da central.'
                }
                checked={modoWhatsapp === 'tenant'}
                onCheckedChange={(v) => mudar({ modoWhatsapp: v ? 'tenant' : 'platform' })}
                disabled={!whatsapp?.canUseCustom || salvando}
              />
            ) : (
              whatsapp && (
                <p className="text-[12px] leading-relaxed text-muted-2">
                  As mensagens saem pelo número central da AW Code. Enviar pelo número da barbearia ainda não está disponível.
                </p>
              )
            )}
          </div>
        </SecaoConfig>

        {/* Pagamentos */}
        <SecaoConfig
          id="integracao-pagamentos"
          icone={CreditCard}
          titulo="Pagamentos online (PIX e cartão)"
          selo={<SeloConfig tom={pagamento?.hasActiveAccount ? 'ok' : 'neutro'}>{pagamento?.hasActiveAccount ? 'CONTA CONECTADA' : 'SEM CONTA'}</SeloConfig>}
          descricao="Receba sinais e pagamentos no ato do agendamento, direto na sua conta Asaas."
        >
          <div className="space-y-3">
            {!planoPermite ? (
              <NotaConfig tom="importante">Pagamentos online não estão incluídos no plano da sua barbearia. Altere o plano para habilitar.</NotaConfig>
            ) : (
              pagamento && (
                <div className="flex flex-wrap items-center gap-3 rounded-xl border border-border bg-surface-1/50 p-3.5">
                  <span aria-hidden className="flex size-9 flex-none items-center justify-center rounded-lg bg-surface-3 text-muted-foreground">
                    <Landmark className="size-4.5" strokeWidth={1.8} />
                  </span>
                  <div className="min-w-0 flex-1 text-[12px] leading-relaxed">
                    {conta ? (
                      <>
                        <div className="text-[13px] font-semibold text-ink">{conta.name ?? 'Conta Asaas'}</div>
                        {conta.email && <div className="truncate text-muted-2">{conta.email}</div>}
                        <div className={cn('flex items-center gap-1', conta.webhook ? 'text-green-soft' : 'text-ink-gold')}>
                          {conta.webhook && <CheckCircle2 className="size-3.5 flex-none" aria-hidden />}
                          {conta.webhook
                            ? 'Confirmação automática dos pagamentos ativa'
                            : 'Confirmação automática pendente: conecte a conta de novo para ativar'}
                        </div>
                      </>
                    ) : (
                      <div className="text-muted-foreground">Conecte sua conta Asaas para receber os pagamentos direto nela.</div>
                    )}
                  </div>
                  <Button
                    type="button"
                    size="sm"
                    variant={pagamento.hasActiveAccount ? 'outline' : 'default'}
                    onClick={() => setConectarAberto(true)}
                    disabled={salvando}
                  >
                    {pagamento.hasActiveAccount ? 'Trocar conta Asaas' : 'Conectar conta Asaas'}
                  </Button>
                </div>
              )
            )}
            {planoPermite && conta && (
              <div className="grid gap-3 lg:grid-cols-2">
                <LinhaAlternar
                  icone={QrCode}
                  titulo="Aceitar PIX"
                  texto="Pagamento na hora, com o QR Code no site."
                  checked={pix}
                  onCheckedChange={(v) => mudar({ pix: v })}
                  disabled={salvando}
                />
                <LinhaAlternar
                  icone={CreditCard}
                  titulo="Aceitar cartão"
                  texto="Também vale para as assinaturas dos planos."
                  checked={cartao}
                  onCheckedChange={(v) => mudar({ cartao: v })}
                  disabled={salvando}
                />
              </div>
            )}
            <LinhaAlternar
              icone={Wallet}
              titulo="Cobrar pagamento online"
              ariaLabel="Habilitar pagamento online"
              texto="O cliente paga ao agendar pelo site — o valor total ou só o sinal, conforme a Proteção contra faltas."
              checked={planoPermite && cobrarOnline}
              onCheckedChange={(v) => mudar({ onlinePaymentEnabled: v })}
              disabled={!planoPermite || !pagamento?.hasActiveAccount || salvando}
            />
          </div>
        </SecaoConfig>

        {/* Planos vendidos pela barbearia aos clientes */}
        <SecaoConfig
          id="integracao-planos"
          icone={Repeat}
          titulo="Alterações de preço e ciclo dos planos"
          descricao="O que acontece quando você editar o valor ou a periodicidade de um plano que já tem assinantes."
        >
          <div className="grid gap-2.5 sm:grid-cols-2" role="radiogroup" aria-label="Ao alterar um plano com assinantes">
            <OpcaoCartao
              ativo={politica !== 'update_existing'}
              onClick={() => mudar({ membershipPlanChangePolicy: 'preserve_existing' })}
              disabled={!pagamento || salvando}
              titulo="Preservar assinantes atuais"
              texto="O novo preço/ciclo vale somente para novas assinaturas. Clientes atuais mantêm o contratado."
            />
            <OpcaoCartao
              ativo={politica === 'update_existing'}
              onClick={() => mudar({ membershipPlanChangePolicy: 'update_existing' })}
              disabled={!pagamento || salvando}
              titulo="Atualizar assinantes atuais"
              texto="Atualiza todas as recorrências ativas no Asaas; a mudança entra no próximo ciclo."
            />
          </div>
        </SecaoConfig>
      </LayoutConfig>

      <BarraDeAcoes
        alterado={alterado}
        salvando={salvando}
        onSalvar={onSalvar}
        onCancelar={() => setRascunho({})}
        rotuloSalvar="Salvar configurações"
      />
      <AvisoAlteracoesNaoSalvas
        ativo={alterado}
        mensagem="Você alterou as integrações e ainda não salvou. Se sair agora, as alterações serão perdidas."
      />

      <ConectarAsaasDialog
        open={conectarAberto}
        onOpenChange={setConectarAberto}
        ambiente={pagamento?.asaasEnvironment ?? 'sandbox'}
        trocar={!!pagamento?.hasActiveAccount}
      />
    </div>
  )
}
