<?php

namespace App\Models;

use App\Models\Concerns\BelongsToTenant;
use App\Models\Concerns\HasStringId;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;

class MovimentoCaixa extends Model
{
    use BelongsToTenant;
    use HasStringId;

    protected $table = 'movimentos_caixa';

    protected $fillable = ['id', 'tenant_id', 'caixa_id', 'tipo', 'valor', 'motivo', 'criado_por_nome'];

    protected $casts = [
        'valor' => 'float',
    ];

    public function caixa(): BelongsTo
    {
        return $this->belongsTo(Caixa::class);
    }
}
