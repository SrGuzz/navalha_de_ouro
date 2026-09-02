<?php

namespace App\Models;

use App\Models\Concerns\BelongsToTenant;
use App\Models\Concerns\HasStringId;
use Illuminate\Database\Eloquent\Model;

/**
 * Token de redefinição de senha ("esqueci a senha"), por tenant e por guard
 * ("cliente" = área do cliente; "user" = painel/equipe). O token é guardado
 * apenas como hash; o texto puro só existe no link do e-mail. Uso único
 * (consumed_at) com expiração (expires_at). Ver PasswordResetService.
 */
class PasswordReset extends Model
{
    use BelongsToTenant;
    use HasStringId;

    protected $table = 'password_resets';

    protected $fillable = [
        'id', 'tenant_id', 'guard', 'email', 'token_hash', 'expires_at', 'consumed_at',
    ];

    protected $hidden = ['token_hash'];

    protected $casts = [
        'expires_at' => 'datetime',
        'consumed_at' => 'datetime',
    ];
}
