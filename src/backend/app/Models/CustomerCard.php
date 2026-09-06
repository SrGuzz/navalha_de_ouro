<?php

namespace App\Models;

use App\Models\Concerns\BelongsToTenant;
use App\Models\Concerns\HasStringId;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;
use Illuminate\Database\Eloquent\SoftDeletes;

/** Cartão tokenizado no provider. PAN e CVV nunca são persistidos. */
class CustomerCard extends Model
{
    use BelongsToTenant;
    use HasStringId;
    use SoftDeletes;

    protected $table = 'customer_cards';

    protected $fillable = [
        'id', 'tenant_id', 'cliente_id', 'payment_account_id', 'provider',
        'provider_token', 'brand', 'last_four', 'expiry_month', 'expiry_year',
        'holder_name', 'is_default',
    ];

    protected $hidden = ['provider_token'];

    protected $casts = [
        'provider_token' => 'encrypted',
        'expiry_month' => 'integer',
        'expiry_year' => 'integer',
        'is_default' => 'boolean',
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
