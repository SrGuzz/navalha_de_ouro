<?php

namespace App\Support\SaasBilling;

use App\Enums\SaasInvoiceStatus;

/** Traduz eventos/status de cobrança do Asaas para o SaasInvoiceStatus. */
class AsaasSaasStatusMapper
{
    public static function fromEvent(?string $event): ?SaasInvoiceStatus
    {
        return match ($event) {
            'PAYMENT_RECEIVED', 'PAYMENT_CONFIRMED', 'PAYMENT_RECEIVED_IN_CASH' => SaasInvoiceStatus::Paid,
            'PAYMENT_OVERDUE' => SaasInvoiceStatus::Expired,
            'PAYMENT_DELETED' => SaasInvoiceStatus::Cancelled,
            'PAYMENT_REFUNDED' => SaasInvoiceStatus::Refunded,
            default => null,
        };
    }

    public static function fromStatus(?string $status): ?SaasInvoiceStatus
    {
        return match ($status) {
            'RECEIVED', 'CONFIRMED', 'RECEIVED_IN_CASH' => SaasInvoiceStatus::Paid,
            'OVERDUE' => SaasInvoiceStatus::Expired,
            'REFUNDED' => SaasInvoiceStatus::Refunded,
            'DELETED' => SaasInvoiceStatus::Cancelled,
            default => null,
        };
    }
}
