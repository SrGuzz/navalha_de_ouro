<?php

namespace App\Models;

use App\Models\Concerns\BelongsToTenant;
use App\Models\Concerns\HasStringId;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;

class Assinatura extends Model
{
    use BelongsToTenant;
    use HasStringId;

    protected $fillable = [
        'id', 'tenant_id', 'cliente_id', 'cliente_nome', 'plano_id', 'plano_nome',
        'status', 'uso_ciclo_label', 'proxima_cobranca',
    ];

    public function cliente(): BelongsTo
    {
        return $this->belongsTo(Cliente::class);
    }

    public function plano(): BelongsTo
    {
        return $this->belongsTo(Plano::class);
    }
}
