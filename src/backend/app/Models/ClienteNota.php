<?php

namespace App\Models;

use App\Models\Concerns\BelongsToTenant;
use App\Models\Concerns\HasStringId;
use Illuminate\Database\Eloquent\Builder;
use Illuminate\Database\Eloquent\Model;

/**
 * Nota interna sobre o cliente, escrita por alguém da equipe. `privada` = só o
 * autor vê; senão toda a equipe vê. O cliente nunca vê.
 */
class ClienteNota extends Model
{
    use BelongsToTenant;
    use HasStringId;

    public const LIMITE = 2000;

    protected $table = 'clientes_notas';

    protected $fillable = ['id', 'tenant_id', 'cliente_id', 'user_id', 'autor_nome', 'texto', 'privada'];

    protected function casts(): array
    {
        return ['privada' => 'boolean'];
    }

    /** Notas que este usuário pode ver: as da equipe e as privadas dele. */
    public function scopeVisiveisPara(Builder $query, User $user): Builder
    {
        return $query->where(fn ($q) => $q->where('privada', false)->orWhere('user_id', $user->id));
    }
}
