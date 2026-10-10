<?php

namespace App\Models;

use App\Models\Concerns\BelongsToTenant;
use App\Models\Concerns\HasStringId;
use Illuminate\Database\Eloquent\Model;

/** Conta de recebimento da barbearia. access_token e webhook_token são cifrados e nunca expostos. */
class PaymentAccount extends Model
{
    use BelongsToTenant;
    use HasStringId;

    protected $table = 'payment_accounts';

    protected $fillable = [
        'id', 'tenant_id', 'provider', 'environment', 'provider_account_id', 'account_name', 'account_email',
        'access_token', 'webhook_id', 'webhook_token',
        'status', 'pix_enabled', 'credit_card_enabled', 'boleto_enabled', 'connected_at', 'connected_by',
    ];

    // Cifrados em repouso; ocultos em qualquer serialização (respostas/logs).
    protected $hidden = ['access_token', 'webhook_token'];

    protected $casts = [
        'access_token' => 'encrypted',
        'webhook_token' => 'encrypted',
        'pix_enabled' => 'boolean',
        'credit_card_enabled' => 'boolean',
        'boleto_enabled' => 'boolean',
        'connected_at' => 'datetime',
    ];
}
