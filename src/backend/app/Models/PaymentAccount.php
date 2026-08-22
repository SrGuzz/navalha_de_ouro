<?php

namespace App\Models;

use App\Models\Concerns\BelongsToTenant;
use App\Models\Concerns\HasStringId;
use Illuminate\Database\Eloquent\Model;

/** Conta de recebimento da barbearia. O access_token é cifrado e nunca exposto. */
class PaymentAccount extends Model
{
    use BelongsToTenant;
    use HasStringId;

    protected $table = 'payment_accounts';

    protected $fillable = [
        'id', 'tenant_id', 'provider', 'provider_account_id', 'access_token',
        'status', 'pix_enabled', 'credit_card_enabled', 'boleto_enabled',
    ];

    // Cifrado em repouso; oculto em qualquer serialização (respostas/logs).
    protected $hidden = ['access_token'];

    protected $casts = [
        'access_token' => 'encrypted',
        'pix_enabled' => 'boolean',
        'credit_card_enabled' => 'boolean',
        'boleto_enabled' => 'boolean',
    ];
}
