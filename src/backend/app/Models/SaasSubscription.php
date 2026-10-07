<?php

namespace App\Models;

use App\Enums\SaasSubscriptionStatus;
use App\Models\Concerns\HasStringId;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;
use Illuminate\Database\Eloquent\Relations\HasMany;

/** Assinatura de um tenant no SaaS (receita da plataforma). */
class SaasSubscription extends Model
{
    use HasStringId;

    protected $table = 'saas_subscriptions';

    protected $fillable = [
        'id', 'tenant_id', 'saas_plan_id', 'provider', 'provider_customer_id',
        'provider_subscription_id', 'status', 'starts_at', 'trial_ends_at',
        'current_period_start', 'current_period_end', 'grace_period_ends_at',
        'cancelled_at', 'ended_at', 'billing_anchor_day', 'suspension_reason', 'remote_setup_error',
    ];

    protected $casts = [
        'status' => SaasSubscriptionStatus::class,
        'starts_at' => 'datetime',
        'trial_ends_at' => 'datetime',
        'current_period_start' => 'datetime',
        'current_period_end' => 'datetime',
        'grace_period_ends_at' => 'datetime',
        'cancelled_at' => 'datetime',
        'ended_at' => 'datetime',
        'billing_anchor_day' => 'integer',
    ];

    public function tenant(): BelongsTo
    {
        return $this->belongsTo(Tenant::class);
    }

    public function saasPlan(): BelongsTo
    {
        return $this->belongsTo(SaasPlan::class);
    }

    public function invoices(): HasMany
    {
        return $this->hasMany(SaasInvoice::class, 'saas_subscription_id');
    }

    /** Já foi cancelada (mas pode seguir válida até o fim do período). */
    public function cancelada(): bool
    {
        return $this->cancelled_at !== null;
    }
}
