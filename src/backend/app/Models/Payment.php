<?php

namespace App\Models;

use App\Enums\PaymentMethod;
use App\Enums\PaymentStatus;
use App\Models\Concerns\BelongsToTenant;
use App\Models\Concerns\HasStringId;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;
use Illuminate\Database\Eloquent\Relations\HasOne;

/**
 * Pagamento do fluxo cliente → barbearia. Isolado por tenant. O ciclo de vida
 * financeiro vive AQUI (não no Agendamento). Valores em decimal.
 */
class Payment extends Model
{
    use BelongsToTenant;
    use HasStringId;

    protected $table = 'payments';

    protected $fillable = [
        'id', 'tenant_id', 'agendamento_id', 'cliente_id', 'payment_account_id',
        'provider', 'provider_payment_id', 'amount', 'platform_fee', 'net_amount',
        'method', 'status', 'pix_payload', 'pix_qr_code',
        'expires_at', 'paid_at', 'cancelled_at', 'refunded_at',
    ];

    // pix_payload/pix_qr_code não são segredos, mas só saem via PaymentResource.
    protected $casts = [
        'amount' => 'decimal:2',
        'platform_fee' => 'decimal:2',
        'net_amount' => 'decimal:2',
        'method' => PaymentMethod::class,
        'status' => PaymentStatus::class,
        'expires_at' => 'datetime',
        'paid_at' => 'datetime',
        'cancelled_at' => 'datetime',
        'refunded_at' => 'datetime',
    ];

    public function refundOperation(): HasOne
    {
        return $this->hasOne(PaymentRefundOperation::class);
    }

    public function agendamento(): BelongsTo
    {
        return $this->belongsTo(Agendamento::class);
    }

    public function cliente(): BelongsTo
    {
        return $this->belongsTo(Cliente::class);
    }

    public function account(): BelongsTo
    {
        return $this->belongsTo(PaymentAccount::class, 'payment_account_id');
    }
}
