import { useNavigate } from 'react-router-dom'
import { toast } from 'sonner'
import { AlertTriangle, Loader2 } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { useUpdatePaymentAccount, type PaymentSettings } from '@/features/configuracoes/api'

type Motivo = NonNullable<NonNullable<PaymentSettings['planSales']>['reason']>

const TEXTOS: Record<Motivo, string> = {
  plan: 'O plano da sua barbearia na plataforma não inclui pagamento online, e a assinatura é cobrada no cartão pelo app.',
  no_account: 'Ainda não há uma conta Asaas conectada para receber as mensalidades no cartão.',
  no_card: 'A assinatura é cobrada no cartão, todo mês, e sua conta Asaas está aceitando só PIX.',
}

/**
 * Por que os planos não aparecem para os clientes (mesma regra do servidor que
 * os esconde no site) e a ação que resolve. Quem já assina não é afetado.
 */
export function AvisoVendaPlanos({ motivo }: { motivo: Motivo }) {
  const navigate = useNavigate()
  const salvarConta = useUpdatePaymentAccount()

  function ligarCartao() {
    salvarConta.mutate(
      { cartao: true },
      { onSuccess: () => toast.success('Cartão ligado: seus planos já aparecem para os clientes.') },
    )
  }

  return (
    <div role="alert" className="mb-3.5 flex flex-wrap items-start gap-3 rounded-xl border border-gold/40 bg-gold/5 p-4">
      <AlertTriangle className="mt-0.5 size-5 flex-none text-gold" aria-hidden />
      <div className="min-w-0 flex-1">
        <div className="text-[14px] font-semibold text-ink">Seus planos não aparecem para os clientes</div>
        <p className="mt-0.5 text-[13px] leading-relaxed text-foreground/80">
          {TEXTOS[motivo]} Quem já assina continua normalmente.
        </p>
        <div className="mt-2.5 flex flex-wrap gap-2">
          {motivo === 'no_card' && (
            <Button size="sm" onClick={ligarCartao} disabled={salvarConta.isPending} aria-busy={salvarConta.isPending || undefined}>
              {salvarConta.isPending && <Loader2 className="size-4 animate-spin" aria-hidden />}
              Aceitar cartão
            </Button>
          )}
          {motivo === 'no_account' && (
            <Button size="sm" onClick={() => navigate('/admin/configuracoes?aba=integracoes')}>
              Conectar conta Asaas
            </Button>
          )}
          {motivo === 'plan' && (
            <Button size="sm" onClick={() => navigate('/admin/faturas')}>
              Trocar de plano
            </Button>
          )}
          {motivo === 'no_card' && (
            <Button size="sm" variant="outline" onClick={() => navigate('/admin/configuracoes?aba=integracoes')}>
              Ver integrações
            </Button>
          )}
        </div>
      </div>
    </div>
  )
}
