<?php

namespace App\Models;

use App\Models\Concerns\BelongsToTenant;
use App\Models\Concerns\HasStringId;
use Database\Factories\AvaliacaoFactory;
use Illuminate\Database\Eloquent\Factories\HasFactory;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;

class Avaliacao extends Model
{
    use BelongsToTenant;

    /** @use HasFactory<AvaliacaoFactory> */
    use HasFactory;

    use HasStringId;

    protected $table = 'avaliacoes';

    protected $fillable = [
        'id', 'tenant_id', 'cliente_id', 'agendamento_id', 'barbeiro_id', 'estrelas', 'comentario',
    ];

    protected $casts = [
        'estrelas' => 'integer',
    ];

    public function cliente(): BelongsTo
    {
        return $this->belongsTo(Cliente::class);
    }
}
