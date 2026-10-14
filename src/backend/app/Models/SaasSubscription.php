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
        'id', 'tenant_id', 'saas_plan_id', 'pending_saas_plan_id', 'pending_plan_effective_at', 'provider', 'provider_customer_id',
        'provider_subscription_id', 'status', 'starts_at', 'trial_ends_at',
        'current_period_start', 'current_period_end', 'grace_period_ends_at',
        'cancelled_at', 'ended_at', 'billing_anchor_day', 'suspension_reason', 'remote_setup_error',
        'contracted_price', 'contracted_price_note', 'contracted_price_set_at', 'contracted_price_set_by',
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
        'pending_plan_effective_at' => 'datetime',
        'contracted_price' => 'decimal:2',
        'contracted_price_set_at' => 'datetime',
    ];

    /** Valor cobrado por período: o combinado com a AW Code ou, sem ele, o do plano. */
    public function valorCobrado(?SaasPlan $plano): float
    {
        return $this->contracted_price !== null ? (float) $this->contracted_price : (float) ($plano?->preco ?? 0);
    }

    public function temPrecoCombinado(): bool
    {
        return $this->contracted_price !== null;
    }

    public function tenant(): BelongsTo
    {
        return $this->belongsTo(Tenant::class);
    }

    public function saasPlan(): BelongsTo
    {
        return $this->belongsTo(SaasPlan::class);
    }

    /** Plano que passa a valer no fim do período já pago (rebaixamento agendado). */
    public function pendingPlan(): BelongsTo
    {
        return $this->belongsTo(SaasPlan::class, 'pending_saas_plan_id');
    }

    /** Há rebaixamento agendado que ainda não chegou à data? */
    public function trocaAgendada(): bool
    {
        return $this->pending_saas_plan_id !== null && $this->pending_plan_effective_at?->isFuture() === true;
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
