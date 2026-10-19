<?php

namespace App\Support\Payments;

use App\Enums\PaymentStatus;
use App\Events\PaymentPaid;
use App\Models\Agendamento;
use App\Models\Payment;
use App\Models\Scopes\TenantScope;
use App\Models\Tenant;
use App\Support\CurrentTenant;
use Illuminate\Support\Facades\DB;

/**
 * Regra ÚNICA para aplicar uma transição de status vinda do provider — usada
 * tanto pelo WEBHOOK quanto pela RECONCILIAÇÃO. Concentra idempotência, update do
 * Payment, `paid_at` e o disparo de `PaymentPaid` (que confirma o agendamento e
 * notifica). Concorrência protegida por transação + lock + guarda de estado:
 * webhook e reconciliação detectando o mesmo pagamento produzem UMA só
 * transição e UM só PaymentPaid.
 */
class PaymentStatusSynchronizer
{
    public function sync(string $paymentId, PaymentStatus $novo): void
    {
        if ($novo === PaymentStatus::Refunded) {
            $payment = Payment::withoutGlobalScope(TenantScope::class)->find($paymentId);
            if ($payment && ($tenant = Tenant::find($payment->tenant_id))) {
                app(CurrentTenant::class)->run($tenant, function () use ($payment) {
                    app(PaymentRefundService::class)->observe($payment, PaymentResult::ok((string) $payment->provider_payment_id, 'REFUNDED'), 'webhook', event: 'PAYMENT_REFUNDED');
                    if ($operation = $payment->fresh()->refundOperation) {
                        app(PaymentRefundService::class)->finalize($operation);
                    }
                });
            }

            return;
        }
        $tornouPago = DB::transaction(function () use ($paymentId, $novo) {
            $reference = Payment::withoutGlobalScope(TenantScope::class)->find($paymentId);
            if ($reference?->agendamento_id) {
                Agendamento::withoutGlobalScope(TenantScope::class)->where('tenant_id', $reference->tenant_id)
                    ->whereKey($reference->agendamento_id)->lockForUpdate()->first();
            }
            $payment = Payment::withoutGlobalScope(TenantScope::class)->whereKey($paymentId)->lockForUpdate()->first();

            if (! $payment) {
                return null;
            }

            return $this->aplicar($payment, $novo)
                ? ['tenant' => $payment->tenant_id, 'payment' => $payment->id]
                : null;
        });

        // Fora da transação: efeitos só quando de fato virou "paid" (uma vez).
        if ($tornouPago) {
            PaymentPaid::dispatch($tornouPago['tenant'], $tornouPago['payment']);
        }
    }

    /** Aplica a transição. Retorna true se transicionou para "paid" agora. */
    private function aplicar(Payment $payment, PaymentStatus $novo): bool
    {
        return match ($novo) {
            PaymentStatus::Paid => $this->marcarPago($payment),
            PaymentStatus::Expired => $this->encerrarReserva($payment, ['status' => PaymentStatus::Expired]),
            PaymentStatus::Cancelled => $this->encerrarReserva($payment, ['status' => PaymentStatus::Cancelled, 'cancelled_at' => now()]),
            default => false,
        };
    }

    private function marcarPago(Payment $payment): bool
    {
        // Guarda de idempotência: só transiciona uma vez.
        if (in_array($payment->status, [PaymentStatus::Paid, PaymentStatus::Refunded], true) || $payment->refunded_at !== null || $payment->paid_at !== null) {
            return false;
        }

        $payment->update(['status' => PaymentStatus::Paid, 'paid_at' => now()]);

        return true;
    }

    /** PIX expirado/cancelado libera o horário que aguardava esse pagamento. */
    private function encerrarReserva(Payment $payment, array $campos): bool
    {
        if ($payment->status !== PaymentStatus::Pending) {
            return false;
        }

        $payment->update($campos);

        if ($payment->agendamento_id) {
            Agendamento::withoutGlobalScope(TenantScope::class)
                ->whereKey($payment->agendamento_id)
                ->where('tenant_id', $payment->tenant_id)
                ->where('status', 'aguardando_pagamento')
                // Update direto não passa pelo evento do model: marca aqui a origem.
                ->update(['status' => 'cancelado', 'cancelado_em' => now(), 'cancelado_de' => 'aguardando_pagamento']);
        }

        return false;
    }
}
