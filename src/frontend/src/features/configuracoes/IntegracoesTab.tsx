import { toast } from 'sonner'
import { Switch } from '@/components/ui/switch'
import { cn } from '@/lib/utils'
import {
  usePaymentSettings,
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
  const salvarWhatsapp = useUpdateWhatsAppSettings()

  function togglePagamento(ligar: boolean) {
    salvarPagamento.mutate(
      { onlinePaymentEnabled: ligar },
      {
        onSuccess: () => toast.success(ligar ? 'Pagamento online habilitado' : 'Pagamento online desativado'),
        // O backend recusa ligar sem conta ativa — mostramos a mensagem dele.
        onError: (e) => toast.error(e instanceof Error ? e.message : 'Não foi possível salvar'),
      },
    )
  }

  function toggleWhatsapp(usarProprio: boolean) {
    salvarWhatsapp.mutate(
      { mode: usarProprio ? 'tenant' : 'platform' },
      {
        onSuccess: () => toast.success('Modo de WhatsApp atualizado'),
        onError: (e) => toast.error(e instanceof Error ? e.message : 'Não foi possível salvar'),
      },
    )
  }

  return (
    <div className="grid max-w-160 grid-cols-1 gap-3 sm:grid-cols-2">
      {/* WhatsApp */}
      <div className="rounded-xl border border-border bg-surface-2 p-4.5">
        <div className="mb-2 flex items-center justify-between">
          <span className="text-sm font-bold">WhatsApp Business</span>
          <Badge ok={whatsapp?.mode === 'tenant'}>
            {whatsapp?.mode === 'tenant' ? 'NÚMERO PRÓPRIO' : 'CENTRAL DA PLATAFORMA'}
          </Badge>
        </div>
        <div className="mb-3 text-[12.5px] leading-relaxed text-muted-foreground">
          Confirmações, lembretes 24h antes e links de pagamento enviados automaticamente.
        </div>
        {whatsapp && (
          <div className="mb-3 text-[11.5px] text-muted-2">
            Enviadas este mês: {whatsapp.usage.used}
            {whatsapp.usage.limit != null ? ` / ${whatsapp.usage.limit}` : ''}
            {whatsapp.recentErrors > 0 && (
              <span className="ml-2 text-red-soft">{whatsapp.recentErrors} falha(s) recente(s)</span>
            )}
          </div>
        )}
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
      </div>

      {/* Pagamentos */}
      <div className="rounded-xl border border-border bg-surface-2 p-4.5">
        <div className="mb-2 flex items-center justify-between">
          <span className="text-sm font-bold">Pagamentos online (PIX)</span>
          <Badge ok={!!pagamento?.hasActiveAccount}>
            {pagamento?.hasActiveAccount ? 'CONTA CONECTADA' : 'SEM CONTA'}
          </Badge>
        </div>
        <div className="mb-3 text-[12.5px] leading-relaxed text-muted-foreground">
          Receba sinais e pagamentos via PIX no ato do agendamento. Repasse conforme o provedor.
        </div>
        {!pagamento?.hasActiveAccount && (
          <div className="mb-3 text-[11.5px] text-muted-2">
            Conecte uma conta de recebimento para habilitar o pagamento online.
          </div>
        )}
        <label className="flex items-center justify-between">
          <span className="text-[12.5px] text-muted-foreground">Cobrar pagamento online</span>
          <Switch
            aria-label="Habilitar pagamento online"
            disabled={!pagamento?.hasActiveAccount || salvarPagamento.isPending}
            checked={!!pagamento?.onlinePaymentEnabled}
            onCheckedChange={togglePagamento}
          />
        </label>
      </div>
    </div>
  )
}
