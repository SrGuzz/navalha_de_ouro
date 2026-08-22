<?php

namespace App\Support\SaasBilling;

use App\Enums\SaasInvoiceStatus;
use App\Enums\SaasSubscriptionStatus;
use App\Events\SaasInvoicePaid;
use App\Events\SaasSubscriptionActivated;
use App\Events\SaasSubscriptionPastDue;
use App\Models\SaasInvoice;
use App\Models\SaasPlan;
use App\Models\SaasSubscription;
use Illuminate\Support\Facades\DB;

/**
 * Regra ÚNICA para aplicar uma transição de status de FATURA vinda do provider —
 * usada pelo WEBHOOK e pela RECONCILIAÇÃO. Concentra idempotência, update da
 * fatura, ativação/renovação da assinatura, auditoria e disparo de eventos (uma
 * vez). Concorrência protegida por transação + lock + guarda de estado.
 */
class SaasSubscriptionSynchronizer
{
    public function syncInvoice(string $invoiceId, SaasInvoiceStatus $novo): void
    {
        $eventos = DB::transaction(function () use ($invoiceId, $novo) {
            $invoice = SaasInvoice::whereKey($invoiceId)->lockForUpdate()->first();
            if (! $invoice) {
                return [];
            }

            return $this->aplicar($invoice, $novo);
        });

        // Fora da transação: dispara os eventos resultantes (uma única vez).
        foreach ($eventos as $evento) {
            event($evento);
        }
    }

    /**
     * @return array<int, object>
     */
    private function aplicar(SaasInvoice $invoice, SaasInvoiceStatus $novo): array
    {
        return match ($novo) {
            SaasInvoiceStatus::Paid => $this->marcarPaga($invoice),
            SaasInvoiceStatus::Expired => $this->marcarExpirada($invoice),
            SaasInvoiceStatus::Cancelled => $this->simples($invoice, ['status' => SaasInvoiceStatus::Cancelled, 'cancelled_at' => now()]),
            SaasInvoiceStatus::Refunded => $this->simples($invoice, ['status' => SaasInvoiceStatus::Refunded]),
            default => [],
        };
    }

    /**
     * @return array<int, object>
     */
    private function marcarPaga(SaasInvoice $invoice): array
    {
        if ($invoice->status === SaasInvoiceStatus::Paid) {
            return []; // idempotência: já paga
        }

        $invoice->update(['status' => SaasInvoiceStatus::Paid, 'paid_at' => now()]);
        SaasAudit::log('invoice_paid', $invoice->tenant_id, $invoice->saas_subscription_id, ['invoice_id' => $invoice->id]);

        $eventos = [new SaasInvoicePaid($invoice->tenant_id, $invoice->saas_subscription_id, $invoice->id)];

        $sub = SaasSubscription::find($invoice->saas_subscription_id);
        if ($sub) {
            $eraAtiva = $sub->status === SaasSubscriptionStatus::Active;
            $this->ativarOuRenovar($sub);

            if (! $eraAtiva) {
                SaasAudit::log('subscription_activated', $sub->tenant_id, $sub->id);
                $eventos[] = new SaasSubscriptionActivated($sub->tenant_id, $sub->id);
            }
        }

        return $eventos;
    }

    /**
     * @return array<int, object>
     */
    private function marcarExpirada(SaasInvoice $invoice): array
    {
        if ($invoice->status === SaasInvoiceStatus::Expired) {
            return [];
        }

        $invoice->update(['status' => SaasInvoiceStatus::Expired, 'expired_at' => now()]);

        $sub = SaasSubscription::find($invoice->saas_subscription_id);
        if ($sub && in_array($sub->status, [SaasSubscriptionStatus::Trialing, SaasSubscriptionStatus::Active], true)) {
            $sub->update([
                'status' => SaasSubscriptionStatus::PastDue,
                'grace_period_ends_at' => now()->addDays((int) config('saas_billing.grace_days', 7)),
            ]);
            SaasAudit::log('subscription_past_due', $sub->tenant_id, $sub->id);

            return [new SaasSubscriptionPastDue($sub->tenant_id, $sub->id)];
        }

        return [];
    }

    /**
     * @param  array<string, mixed>  $campos
     * @return array<int, object>
     */
    private function simples(SaasInvoice $invoice, array $campos): array
    {
        if ($invoice->status !== $campos['status']) {
            $invoice->update($campos);
        }

        return [];
    }

    private function ativarOuRenovar(SaasSubscription $sub): void
    {
        $plan = SaasPlan::find($sub->saas_plan_id);
        $intervalo = $plan?->billingInterval() ?? \App\Enums\BillingInterval::Monthly;

        // Renovação contínua: parte do fim do período atual se ainda no futuro.
        $base = ($sub->current_period_end && $sub->current_period_end->isFuture())
            ? $sub->current_period_end
            : now();

        $sub->update([
            'status' => SaasSubscriptionStatus::Active,
            'current_period_start' => $base,
            'current_period_end' => $intervalo->advance($base),
            'grace_period_ends_at' => null,
        ]);
    }
}
