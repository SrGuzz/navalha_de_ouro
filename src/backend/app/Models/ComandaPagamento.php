<?php

namespace App\Models;

use App\Models\Concerns\BelongsToTenant;
use App\Models\Concerns\HasStringId;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;

class ComandaPagamento extends Model
{
    use BelongsToTenant;
    use HasStringId;

    protected $table = 'comanda_pagamentos';

    protected $fillable = ['id', 'tenant_id', 'comanda_id', 'caixa_id', 'forma', 'valor'];

    protected $casts = [
        'valor' => 'float',
    ];

    public function comanda(): BelongsTo
    {
        return $this->belongsTo(Comanda::class);
    }
}
