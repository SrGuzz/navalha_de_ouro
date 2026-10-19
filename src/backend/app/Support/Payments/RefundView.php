<?php

namespace App\Support\Payments;

use App\Enums\PaymentStatus;
use App\Models\Agendamento;
use App\Models\Payment;

class RefundView
{
    public static function forAppointment(Agendamento $appointment): array
    {
        return self::forPayment(Payment::where('agendamento_id', $appointment->id)->latest()->first());
    }

    public static function forPayment(?Payment $payment): array
    {
        $operation = $payment?->refundOperation;
        $legacy = $payment && ! $operation && ($payment->status === PaymentStatus::Refunded || $payment->refunded_at);

        return [
            'refundStatus' => $operation?->status ?? ($legacy ? 'pending' : null),
            'refundAmount' => $operation?->amount ?? ($legacy ? $payment->amount : null),
            'refundConfirmedAmount' => $operation?->confirmed_amount ?? '0.00',
            'refundRequestedAt' => $operation?->requested_at?->toIso8601String(),
            'refundAcceptedAt' => $operation?->accepted_at?->toIso8601String(),
            'refundCompletedAt' => $operation?->completed_at?->toIso8601String(),
            'refundNeedsVerification' => $operation?->needs_verification ?? (bool) $legacy,
        ];
    }
}
