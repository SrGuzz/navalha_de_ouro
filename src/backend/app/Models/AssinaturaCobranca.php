<?php

namespace App\Models;

use App\Enums\PaymentMethod;
use App\Enums\PaymentStatus;
use App\Models\Concerns\BelongsToTenant;
use App\Models\Concerns\HasStringId;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;

/**
 * Cobrança recorrente da assinatura do cliente (Plano Clube). Registrada pelo
 * webhook do Asaas (e pelo backfill); só informa o histórico — o benefício e o
 * ciclo de uso continuam decididos na Assinatura.
 */
class AssinaturaCobranca extends Model
{
    use BelongsToTenant;
    use HasStringId;

    protected $table = 'assinatura_cobrancas';

    protected $fillable = [
        'id', 'tenant_id', 'assinatura_id', 'cliente_id', 'provider', 'provider_payment_id',
        'plano_nome', 'amount', 'status', 'method', 'due_date', 'paid_at', 'refunded_at',
    ];

    protected $casts = [
        'amount' => 'decimal:2',
        'status' => PaymentStatus::class,
        'method' => PaymentMethod::class,
        'due_date' => 'date:Y-m-d',
        'paid_at' => 'datetime',
        'refunded_at' => 'datetime',
    ];

    public function assinatura(): BelongsTo
    {
        return $this->belongsTo(Assinatura::class);
    }

    public function cliente(): BelongsTo
    {
        return $this->belongsTo(Cliente::class);
    }
}
