<?php

namespace App\Support\Payments;

use App\Enums\PaymentStatus;

/** Traduz eventos/status do Asaas para o PaymentStatus do domínio. */
class AsaasStatusMapper
{
    public static function fromEvent(?string $event): ?PaymentStatus
    {
        return match ($event) {
            'PAYMENT_CREATED' => PaymentStatus::Pending,
            'PAYMENT_RECEIVED', 'PAYMENT_CONFIRMED', 'PAYMENT_RECEIVED_IN_CASH' => PaymentStatus::Paid,
            'PAYMENT_OVERDUE' => PaymentStatus::Expired,
            'PAYMENT_DELETED' => PaymentStatus::Cancelled,
            'PAYMENT_REFUNDED' => PaymentStatus::Refunded,
            default => null, // eventos não relevantes ao ciclo básico são ignorados
        };
    }

    public static function fromStatus(?string $status): ?PaymentStatus
    {
        return match ($status) {
            'PENDING', 'AWAITING_RISK_ANALYSIS' => PaymentStatus::Pending,
            'RECEIVED', 'CONFIRMED', 'RECEIVED_IN_CASH' => PaymentStatus::Paid,
            'OVERDUE' => PaymentStatus::Expired,
            'REFUNDED', 'REFUND_REQUESTED' => PaymentStatus::Refunded,
            'DELETED' => PaymentStatus::Cancelled,
            default => null,
        };
    }
}
