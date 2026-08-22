<?php

namespace App\Models;

use App\Models\Concerns\HasStringId;
use Illuminate\Database\Eloquent\Model;

/**
 * Registro de idempotência de webhooks. GLOBAL de propósito (sem BelongsToTenant):
 * o webhook não tem contexto de tenant; o tenant é resolvido pelo pagamento.
 */
class PaymentWebhookEvent extends Model
{
    use HasStringId;

    protected $table = 'payment_webhook_events';

    protected $fillable = [
        'id', 'provider', 'provider_event_id', 'event_type', 'payment_id', 'dedup_key', 'processed_at',
    ];

    protected $casts = [
        'processed_at' => 'datetime',
    ];
}
