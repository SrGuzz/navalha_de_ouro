<?php

namespace App\Console\Commands;

use App\Enums\SaasSubscriptionStatus;
use App\Events\SaasSubscriptionPastDue;
use App\Events\SaasSubscriptionSuspended;
use App\Jobs\PrepareSaasRecurrence;
use App\Models\SaasSubscription;
use App\Support\SaasBilling\SaasAudit;
use App\Support\SaasBilling\SaasBillingManager;
use Illuminate\Console\Command;

/**
 * Transições de assinatura baseadas em TEMPO (sem HTTP): não suspende no mesmo
 * segundo do vencimento — respeita trial e grace period.
 *   trialing (trial vencido, sem pagamento) → past_due (+ grace) e, se o plano
 *     é pago e a recorrência ainda não existe, cria-a agora: a 1ª cobrança só
 *     é emitida depois do trial (vencimento = hoje).
 *   past_due (grace vencido)                → suspended
 *   cancelada (período encerrado)           → ended
 *   rebaixamento agendado (data chegou)     → plano novo gravado
 */
class ProcessSaasSubscriptionLifecycle extends Command
{
    protected $signature = 'saas:process-subscription-lifecycle';

    protected $description = 'Aplica transições de assinatura SaaS por tempo (trial, grace, término).';

    public function handle(SaasBillingManager $billing): int
    {
        $agora = now();
        $graceDias = (int) config('saas_billing.grace_days', 7);

        // Rebaixamento agendado para o fim do período pago: grava o plano novo.
        SaasSubscription::whereNotNull('pending_saas_plan_id')
            ->where('pending_plan_effective_at', '<=', $agora)->get()
            ->each(fn (SaasSubscription $sub) => $billing->applyScheduledChange($sub));

        // Trial vencido e ainda sem pagamento (senão já estaria active) → past_due.
        SaasSubscription::where('status', SaasSubscriptionStatus::Trialing->value)
            ->whereNotNull('trial_ends_at')->where('trial_ends_at', '<', $agora)->get()
            ->each(function (SaasSubscription $sub) use ($agora, $graceDias) {
                $sub->update([
                    'status' => SaasSubscriptionStatus::PastDue,
                    'grace_period_ends_at' => $agora->copy()->addDays($graceDias),
                ]);
                SaasAudit::log('subscription_past_due', $sub->tenant_id, $sub->id, ['origem' => 'trial_expirado']);
                event(new SaasSubscriptionPastDue($sub->tenant_id, $sub->id));

                // Plano pago sem recorrência: chegou a hora de emitir a 1ª cobrança.
                // O job é idempotente e ignora plano grátis.
                if (! $sub->provider_subscription_id) {
                    PrepareSaasRecurrence::dispatch($sub->tenant_id);
                }
            });

        // Grace vencido → suspende (só restrição de acesso; nada é apagado).
        SaasSubscription::where('status', SaasSubscriptionStatus::PastDue->value)
            ->whereNotNull('grace_period_ends_at')->where('grace_period_ends_at', '<', $agora)->get()
            ->each(function (SaasSubscription $sub) {
                $sub->update(['status' => SaasSubscriptionStatus::Suspended, 'suspension_reason' => 'financial']);
                SaasAudit::log('subscription_suspended', $sub->tenant_id, $sub->id, ['origem' => 'grace_expirado']);
                event(new SaasSubscriptionSuspended($sub->tenant_id, $sub->id));
            });

        // Cancelada com período encerrado → marca término (libera a "vaga").
        SaasSubscription::where('status', SaasSubscriptionStatus::Canceled->value)
            ->whereNull('ended_at')->whereNotNull('current_period_end')->where('current_period_end', '<', $agora)->get()
            ->each(function (SaasSubscription $sub) {
                $sub->update(['ended_at' => now()]);
                SaasAudit::log('subscription_ended', $sub->tenant_id, $sub->id);
            });

        $this->info('Ciclo de vida de assinaturas processado.');

        return self::SUCCESS;
    }
}
