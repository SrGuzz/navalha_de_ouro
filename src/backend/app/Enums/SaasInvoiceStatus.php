<?php

namespace App\Enums;

/** Situação de uma fatura (mensalidade) do SaaS. Separado de PaymentStatus. */
enum SaasInvoiceStatus: string
{
    case Pending = 'pending';
    case Paid = 'paid';
    case Cancelled = 'cancelled';
    case Expired = 'expired';
    case Refunded = 'refunded';
}
