<?php

namespace App\Models;

use App\Models\Concerns\HasStringId;
use Illuminate\Database\Eloquent\Model;

/** Idempotência dos webhooks de billing SaaS (separado de payment_webhook_events). */
class SaasBillingWebhookEvent extends Model
{
    use HasStringId;

    protected $table = 'saas_billing_webhook_events';

    protected $fillable = [
        'id', 'provider', 'provider_event_id', 'event_type', 'saas_invoice_id', 'dedup_key', 'processed_at',
    ];

    protected $casts = ['processed_at' => 'datetime'];
}
