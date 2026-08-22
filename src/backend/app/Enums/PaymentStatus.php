<?php

namespace App\Enums;

/**
 * Status do pagamento (fluxo cliente → barbearia). Centralizado — nenhuma string
 * de status deve aparecer solta no código.
 */
enum PaymentStatus: string
{
    case Pending = 'pending';
    case Paid = 'paid';
    case Failed = 'failed';
    case Cancelled = 'cancelled';
    case Expired = 'expired';
    case Refunded = 'refunded';

    /** Estado terminal (não muda mais por fluxo normal). */
    public function isFinal(): bool
    {
        return $this !== self::Pending;
    }
}
