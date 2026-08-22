<?php

namespace App\Models;

use App\Enums\SaasInvoiceStatus;
use App\Models\Concerns\HasStringId;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;

/** Fatura (mensalidade) do SaaS. Domínio de plataforma — sem escopo de tenant. */
class SaasInvoice extends Model
{
    use HasStringId;

    protected $table = 'saas_invoices';

    protected $fillable = [
        'id', 'tenant_id', 'saas_subscription_id', 'provider', 'provider_payment_id',
        'amount', 'status', 'due_at', 'paid_at', 'cancelled_at', 'expired_at',
    ];

    protected $casts = [
        'amount' => 'decimal:2',
        'status' => SaasInvoiceStatus::class,
        'due_at' => 'datetime',
        'paid_at' => 'datetime',
        'cancelled_at' => 'datetime',
        'expired_at' => 'datetime',
    ];

    public function subscription(): BelongsTo
    {
        return $this->belongsTo(SaasSubscription::class, 'saas_subscription_id');
    }

    public function tenant(): BelongsTo
    {
        return $this->belongsTo(Tenant::class);
    }
}
