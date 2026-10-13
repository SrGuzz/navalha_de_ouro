<?php

namespace App\Models;

use App\Models\Concerns\BelongsToTenant;
use App\Models\Concerns\HasStringId;
use Illuminate\Database\Eloquent\Model;

/**
 * Um aparelho inscrito nas notificações do app. As chaves de criptografia do
 * navegador ficam cifradas e nunca saem na API.
 */
class PushInscricao extends Model
{
    use BelongsToTenant;
    use HasStringId;

    public const DONO_USER = 'user';

    public const DONO_CLIENTE = 'cliente';

    protected $table = 'push_inscricoes';

    protected $fillable = [
        'id', 'tenant_id', 'dono_tipo', 'dono_id', 'endpoint', 'endpoint_hash',
        'chave_p256dh', 'chave_auth', 'aparelho', 'ultimo_envio_em',
    ];

    protected $hidden = ['endpoint', 'chave_p256dh', 'chave_auth'];

    protected function casts(): array
    {
        return [
            'chave_p256dh' => 'encrypted',
            'chave_auth' => 'encrypted',
            'ultimo_envio_em' => 'datetime',
        ];
    }

    public static function hashDoEndpoint(string $endpoint): string
    {
        return hash('sha256', $endpoint);
    }
}
