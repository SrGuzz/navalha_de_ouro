<?php

namespace App\Support\Payments;

use App\Enums\PaymentStatus;
use App\Events\PaymentPaid;
use App\Models\Agendamento;
use App\Models\Payment;
use App\Models\Scopes\TenantScope;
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
        $tornouPago = DB::transaction(function () use ($paymentId, $novo) {
            $payment = Payment::withoutGlobalScope(TenantScope::class)
                ->whereKey($paymentId)
                ->lockForUpdate()
                ->first();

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
            PaymentStatus::Refunded => $this->refund($payment),
            default => false,
        };
    }

    private function marcarPago(Payment $payment): bool
    {
        // Guarda de idempotência: só transiciona uma vez.
        if ($payment->status === PaymentStatus::Paid) {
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

    private function refund(Payment $payment): bool
    {
        if ($payment->status !== PaymentStatus::Refunded) {
            $payment->update(['status' => PaymentStatus::Refunded, 'refunded_at' => now()]);
        }

        return false;
    }
}
