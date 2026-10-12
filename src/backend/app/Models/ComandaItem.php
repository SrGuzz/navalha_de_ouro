<?php

namespace App\Models;

use App\Models\Concerns\HasStringId;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;

class ComandaItem extends Model
{
    use HasStringId;

    protected $table = 'comanda_itens';

    public $timestamps = false;

    protected $fillable = [
        'id', 'comanda_id', 'nome', 'tipo', 'quantidade', 'servico_id', 'produto_id', 'valor', 'coberto', 'observacao',
        // Pagamento online que já quitou o item (serviço pago pelo site).
        'payment_id',
    ];

    protected $casts = [
        'valor' => 'float',
        'quantidade' => 'integer',
        'coberto' => 'boolean',
    ];

    public function comanda(): BelongsTo
    {
        return $this->belongsTo(Comanda::class);
    }
}
