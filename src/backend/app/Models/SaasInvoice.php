<?php

namespace App\Models;

use App\Enums\SaasInvoiceStatus;
use App\Models\Concerns\HasStringId;
use Illuminate\Database\Eloquent\Builder;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;
use Illuminate\Database\Eloquent\Relations\HasMany;

/** Fatura (mensalidade) do SaaS. Domínio de plataforma — sem escopo de tenant. */
class SaasInvoice extends Model
{
    use HasStringId;

    protected $table = 'saas_invoices';

    protected $fillable = [
        'id', 'tenant_id', 'saas_subscription_id', 'provider', 'provider_payment_id',
        'amount', 'status', 'due_at', 'paid_at', 'cancelled_at', 'expired_at',
        'billing_type', 'paid_billing_type', 'invoice_url', 'bank_slip_url', 'period_start', 'period_end',
        'refunded_at', 'card_charge_state', 'card_charge_attempted_at', 'card_charge_error',
        'issued_billing_type', 'paid_card_brand', 'paid_card_last4', 'purpose', 'description',
    ];

    /** Mensalidade do plano (renova o período; atraso bloqueia o acesso). */
    public const PURPOSE_SUBSCRIPTION = 'subscription';

    /** Cobrança avulsa da AW Code: não renova período nem bloqueia o acesso. */
    public const PURPOSE_EXTRA = 'extra';

    public function ehExtra(): bool
    {
        return $this->purpose === self::PURPOSE_EXTRA;
    }

    /**
     * O que o dono vê em Faturas: extra só depois de emitida no Asaas (a
     * recusada ou ainda sem confirmação não é cobrança para ele).
     */
    public function scopeVisivelAoDono(Builder $q): Builder
    {
        return $q->where(fn ($q) => $q->where('purpose', '!=', self::PURPOSE_EXTRA)->orWhereNotNull('provider_payment_id'));
    }

    protected $casts = [
        'amount' => 'decimal:2',
        'status' => SaasInvoiceStatus::class,
        'due_at' => 'datetime',
        'paid_at' => 'datetime',
        'cancelled_at' => 'datetime',
        'expired_at' => 'datetime',
        'refunded_at' => 'datetime',
        'period_start' => 'date',
        'period_end' => 'date',
        'card_charge_attempted_at' => 'datetime',
    ];

    public function subscription(): BelongsTo
    {
        return $this->belongsTo(SaasSubscription::class, 'saas_subscription_id');
    }

    public function eventos(): HasMany
    {
        return $this->hasMany(SaasInvoiceEvent::class)->orderBy('created_at')->orderBy('id');
    }

    public function tenant(): BelongsTo
    {
        return $this->belongsTo(Tenant::class);
    }
}
