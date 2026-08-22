<?php

namespace App\Models;

use App\Models\Concerns\BelongsToTenant;
use App\Models\Concerns\HasStringId;
use Illuminate\Database\Eloquent\Model;

/**
 * Verificação de telefone por OTP — atende tanto o cliente autenticado quanto o
 * pré-cadastro. O código e o token são guardados apenas como hash. Após validar
 * o código emite-se um token de uso único (referência segura) que o cadastro
 * consome, garantindo que o telefone do Customer é exatamente o verificado.
 */
class PhoneVerification extends Model
{
    use BelongsToTenant;
    use HasStringId;

    protected $table = 'phone_verifications';

    protected $fillable = [
        'id', 'tenant_id', 'phone', 'code_hash', 'expires_at',
        'attempts', 'resends', 'last_sent_at', 'verified_at', 'token_hash', 'consumed_at',
    ];

    protected $hidden = ['code_hash', 'token_hash'];

    protected $casts = [
        'expires_at' => 'datetime',
        'last_sent_at' => 'datetime',
        'verified_at' => 'datetime',
        'consumed_at' => 'datetime',
        'attempts' => 'integer',
        'resends' => 'integer',
    ];
}
