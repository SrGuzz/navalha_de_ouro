<?php

namespace App\Models;

use App\Models\Concerns\BelongsToTenant;
use App\Models\Concerns\HasStringId;
use Illuminate\Database\Eloquent\Model;

/** Conta WhatsApp própria do tenant. O access_token é cifrado e nunca exposto. */
class WhatsAppAccount extends Model
{
    use BelongsToTenant;
    use HasStringId;

    protected $table = 'whatsapp_accounts';

    protected $fillable = [
        'id', 'tenant_id', 'provider', 'waba_id', 'phone_number_id',
        'business_id', 'access_token', 'phone_number', 'display_name', 'status',
    ];

    // Cifrado em repouso; oculto em qualquer serialização (respostas/logs).
    protected $hidden = ['access_token'];

    protected $casts = [
        'access_token' => 'encrypted',
    ];
}
