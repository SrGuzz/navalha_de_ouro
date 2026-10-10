import { useState } from 'react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Switch } from '@/components/ui/switch'
import { cn } from '@/lib/utils'
import { ConectarAsaasDialog } from './ConectarAsaasDialog'
import {
  usePaymentSettings,
  useUpdatePaymentAccount,
  useUpdatePaymentSettings,
  useWhatsAppSettings,
  useUpdateWhatsAppSettings,
} from './api'

function Badge({ ok, children }: { ok: boolean; children: React.ReactNode }) {
  return (
    <span
      className={cn(
        'rounded-full px-2.5 py-0.5 text-[10.5px] font-bold',
        ok ? 'bg-green/12 text-green-soft' : 'bg-muted/20 text-muted-2',
      )}
    >
      {children}
    </span>
  )
}

export function IntegracoesTab() {
  const { data: pagamento } = usePaymentSettings()
  const salvarPagamento = useUpdatePaymentSettings()
  const { data: whatsapp } = useWhatsAppSettings()
  const limiteWhatsAppAtingido =
    !!whatsapp && whatsapp.mode !== 'tenant' && whatsapp.usage.limit != null && whatsapp.usage.used >= whatsapp.usage.limit
  // Campo ausente (backend antigo) = sem restrição de plano.
  const planoPermite = pagamento?.onlinePaymentAllowedByPlan !== false
  const salvarWhatsapp = useUpdateWhatsAppSettings()
  const salvarConta = useUpdatePaymentAccount()
  const [conectarAberto, setConectarAberto] = useState(false)
  const conta = pagamento?.account ?? null
  // Número próprio só aparece quando a AW Code já ligou uma conta à barbearia
  // (ou ela já usa): ainda não há como o dono conectar o número sozinho.
  const mostrarNumeroProprio = whatsapp?.mode === 'tenant' || whatsapp?.account?.status === 'active'

  function toggleMetodo(metodo: 'pix' | 'cartao', ligar: boolean) {
    const nome = metodo === 'pix' ? 'PIX' : 'Cartão'
    salvarConta.mutate(
      { [metodo]: ligar },
      { onSuccess: () => toast.success(ligar ? `${nome} habilitado` : `${nome} desativado`) },
    )
  }

  function togglePagamento(ligar: boolean) {
    salvarPagamento.mutate(
      { onlinePaymentEnabled: ligar },
      {
        onSuccess: () => toast.success(ligar ? 'Pagamento online habilitado' : 'Pagamento online desativado'),
        // O backend recusa ligar sem conta ativa — mostramos a mensagem dele.
      },
    )
  }

  function changeMembershipPolicy(policy: 'preserve_existing' | 'update_existing') {
    salvarPagamento.mutate(
      { membershipPlanChangePolicy: policy },
      {
        onSuccess: () => toast.success('Política de alteração dos planos atualizada'),
      },
    )
  }

  function toggleWhatsapp(usarProprio: boolean) {
    salvarWhatsapp.mutate(
      { mode: usarProprio ? 'tenant' : 'platform' },
      {
        onSuccess: () => toast.success('Modo de WhatsApp atualizado'),
      },
    )
  }

  return (
    <div className="grid max-w-160 grid-cols-1 gap-3 sm:grid-cols-2">
      {/* WhatsApp */}
      <div className="rounded-xl border border-border bg-surface-2 p-4.5">
        <div className="mb-2 flex items-center justify-between">
          <span className="text-sm font-bold">WhatsApp Business</span>
          {/* O selo mostra se o envio está ATIVO; o modo (central ou número
              próprio) é só a origem. Antes, o modo central aparecia cinza e
              parecia desligado, mesmo enviando normalmente. */}
          <Badge ok={!!whatsapp?.configured}>
            {whatsapp?.configured ? 'ATIVO' : 'NÃO CONFIGURADO'} ·{' '}
            {whatsapp?.mode === 'tenant' ? 'NÚMERO PRÓPRIO' : 'CENTRAL DA PLATAFORMA'}
          </Badge>
        </div>
        <div className="mb-3 text-[12.5px] leading-relaxed text-muted-foreground">
          Confirmações, lembretes 24h antes e links de pagamento enviados automaticamente.
        </div>
        {limiteWhatsAppAtingido && (
          <div className="mb-3 rounded-lg border border-red/40 bg-red/5 px-3 py-2 text-[11.5px] leading-relaxed text-red-soft">
            Limite de mensagens do plano atingido. Confirmações e lembretes não serão enviados até o próximo mês — altere o
            plano para enviar mais.
          </div>
        )}
        {whatsapp && (
          <div className="mb-3 text-[11.5px] text-muted-2">
            Enviadas este mês: {whatsapp.usage.used}
            {/* O limite do plano vale só para a conta central. */}
            {whatsapp.mode !== 'tenant' && whatsapp.usage.limit != null ? ` / ${whatsapp.usage.limit}` : ''}
            {whatsapp.recentErrors > 0 && (
              <span className="ml-2 text-red-soft">{whatsapp.recentErrors} falha(s) recente(s)</span>
            )}
          </div>
        )}
        {mostrarNumeroProprio ? (
          <label className="flex items-center justify-between">
            <span className="text-[12.5px] text-muted-foreground">
              Usar meu próprio número {whatsapp && !whatsapp.canUseCustom && '(requer upgrade)'}
            </span>
            <Switch
              aria-label="Usar WhatsApp próprio"
              disabled={!whatsapp?.canUseCustom || salvarWhatsapp.isPending}
              checked={whatsapp?.mode === 'tenant'}
              onCheckedChange={toggleWhatsapp}
            />
          </label>
        ) : (
          whatsapp && (
            <div className="text-[11.5px] leading-relaxed text-muted-2">
              As mensagens saem pelo número central da AW Code. Enviar pelo número da barbearia ainda não está
              disponível.
            </div>
          )
        )}
      </div>

      {/* Pagamentos */}
      <div className="rounded-xl border border-border bg-surface-2 p-4.5">
        <div className="mb-2 flex items-center justify-between">
          <span className="text-sm font-bold">Pagamentos online (PIX e cartão)</span>
          <Badge ok={!!pagamento?.hasActiveAccount}>
            {pagamento?.hasActiveAccount ? 'CONTA CONECTADA' : 'SEM CONTA'}
          </Badge>
        </div>
        <div className="mb-3 text-[12.5px] leading-relaxed text-muted-foreground">
          Receba sinais e pagamentos no ato do agendamento, direto na sua conta Asaas.
        </div>
        {!planoPermite ? (
          <div className="mb-3 rounded-lg border border-gold/30 bg-gold/8 px-3 py-2 text-[11.5px] leading-relaxed text-ink-gold">
            Pagamentos online não estão incluídos no plano da sua barbearia. Altere o plano para habilitar.
          </div>
        ) : conta ? (
          <div className="mb-3 rounded-lg border border-border px-3 py-2 text-[11.5px] leading-relaxed">
            <div className="font-semibold text-foreground">{conta.name ?? 'Conta Asaas'}</div>
            {conta.email && <div className="text-muted-2">{conta.email}</div>}
            <div className={conta.webhook ? 'text-green-soft' : 'text-ink-gold'}>
              {conta.webhook
                ? 'Confirmação automática dos pagamentos ativa'
                : 'Confirmação automática pendente: conecte a conta de novo para ativar'}
            </div>
          </div>
        ) : (
          !pagamento?.hasActiveAccount && (
            <div className="mb-3 text-[11.5px] text-muted-2">
              Conecte sua conta Asaas para receber os pagamentos direto nela.
            </div>
          )
        )}
        {planoPermite && pagamento && (
          <Button
            type="button"
            size="sm"
            variant={pagamento.hasActiveAccount ? 'outline' : 'default'}
            className="mb-3"
            onClick={() => setConectarAberto(true)}
          >
            {pagamento.hasActiveAccount ? 'Trocar conta Asaas' : 'Conectar conta Asaas'}
          </Button>
        )}
        {planoPermite && conta && (
          <div className="mb-2 flex flex-col gap-2 border-b border-border pb-2.5">
            <label className="flex items-center justify-between">
              <span className="text-[12.5px] text-muted-foreground">Aceitar PIX</span>
              <Switch
                aria-label="Aceitar PIX"
                disabled={salvarConta.isPending}
                checked={conta.pix}
                onCheckedChange={(v) => toggleMetodo('pix', v)}
              />
            </label>
            <label className="flex items-center justify-between gap-3">
              <span className="text-[12.5px] text-muted-foreground">
                Aceitar cartão <span className="text-muted-2">(também vale para as assinaturas dos planos)</span>
              </span>
              <Switch
                aria-label="Aceitar cartão"
                disabled={salvarConta.isPending}
                checked={conta.cartao}
                onCheckedChange={(v) => toggleMetodo('cartao', v)}
              />
            </label>
          </div>
        )}
        <label className="flex items-center justify-between">
          <span className="text-[12.5px] text-muted-foreground">Cobrar pagamento online</span>
          <Switch
            aria-label="Habilitar pagamento online"
            disabled={!planoPermite || !pagamento?.hasActiveAccount || salvarPagamento.isPending}
            checked={planoPermite && !!pagamento?.onlinePaymentEnabled}
            onCheckedChange={togglePagamento}
          />
        </label>
      </div>

      {/* Planos vendidos pela barbearia aos clientes */}
      <div className="rounded-xl border border-border bg-surface-2 p-4.5 sm:col-span-2">
        <div className="mb-2 text-sm font-bold">Alterações de preço e ciclo dos planos</div>
        <p className="mb-3 text-[12.5px] leading-relaxed text-muted-foreground">
          Define o que acontece quando você editar o valor ou a periodicidade de um plano que já possui assinantes.
        </p>
        <div className="grid gap-2 sm:grid-cols-2">
          <button
            type="button"
            disabled={!pagamento || salvarPagamento.isPending}
            onClick={() => changeMembershipPolicy('preserve_existing')}
            className={cn(
              'rounded-xl border p-3 text-left transition disabled:opacity-60',
              pagamento?.membershipPlanChangePolicy !== 'update_existing'
                ? 'border-gold bg-gold/8'
                : 'border-border hover:border-gold/50',
            )}
          >
            <span className="block text-[12.5px] font-bold">Preservar assinantes atuais</span>
            <span className="mt-1 block text-[11px] leading-relaxed text-muted-foreground">
              O novo preço/ciclo vale somente para novas assinaturas. Clientes atuais mantêm o contratado.
            </span>
          </button>
          <button
            type="button"
            disabled={!pagamento || salvarPagamento.isPending}
            onClick={() => changeMembershipPolicy('update_existing')}
            className={cn(
              'rounded-xl border p-3 text-left transition disabled:opacity-60',
              pagamento?.membershipPlanChangePolicy === 'update_existing'
                ? 'border-gold bg-gold/8'
                : 'border-border hover:border-gold/50',
            )}
          >
            <span className="block text-[12.5px] font-bold">Atualizar assinantes atuais</span>
            <span className="mt-1 block text-[11px] leading-relaxed text-muted-foreground">
              Atualiza todas as recorrências ativas no Asaas; a mudança entra no próximo ciclo.
            </span>
          </button>
        </div>
      </div>

      <ConectarAsaasDialog
        open={conectarAberto}
        onOpenChange={setConectarAberto}
        ambiente={pagamento?.asaasEnvironment ?? 'sandbox'}
        trocar={!!pagamento?.hasActiveAccount}
      />
    </div>
  )
}
