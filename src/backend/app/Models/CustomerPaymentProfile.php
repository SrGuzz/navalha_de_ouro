<?php

namespace App\Models;

use App\Models\Concerns\BelongsToTenant;
use App\Models\Concerns\HasStringId;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;

/**
 * Vínculo cliente ↔ customer no provider (por conta/provider). Isolado por
 * tenant; nunca reutilizado entre tenants.
 */
class CustomerPaymentProfile extends Model
{
    use BelongsToTenant;
    use HasStringId;

    protected $table = 'customer_payment_profiles';

    protected $fillable = [
        'id', 'tenant_id', 'cliente_id', 'payment_account_id', 'provider', 'provider_customer_id',
    ];

    public function cliente(): BelongsTo
    {
        return $this->belongsTo(Cliente::class);
    }

    public function account(): BelongsTo
    {
        return $this->belongsTo(PaymentAccount::class, 'payment_account_id');
    }
}
