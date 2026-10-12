<?php

namespace App\Models;

use App\Models\Concerns\BelongsToTenant;
use App\Models\Concerns\HasStringId;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;
use Illuminate\Database\Eloquent\SoftDeletes;

/**
 * Uma despesa lançada (aluguel de outubro, compra de produtos…). Entra no
 * lucro pelo dia (`data`), paga ou a pagar. Comissões não são lançadas aqui:
 * vêm dos atendimentos.
 */
class Despesa extends Model
{
    use BelongsToTenant;
    use HasStringId;
    use SoftDeletes;

    protected $table = 'despesas';

    public const CATEGORIAS = [
        'aluguel', 'contas', 'pessoal', 'produtos', 'insumos', 'equipamentos',
        'marketing', 'impostos', 'taxas', 'sistemas', 'outros',
    ];

    public const FORMAS = ['pix', 'dinheiro', 'cartao', 'boleto', 'transferencia', 'debito'];

    protected $fillable = [
        'id', 'tenant_id', 'data', 'descricao', 'categoria', 'valor', 'forma', 'paga',
        'observacao', 'despesa_fixa_id', 'criado_por',
    ];

    protected $casts = [
        'data' => 'date:Y-m-d',
        'valor' => 'float',
        'paga' => 'boolean',
    ];

    protected static function booted(): void
    {
        // O mês da despesa: garante que uma fixa entre uma vez só por mês.
        static::saving(function (Despesa $d) {
            $d->competencia = $d->data?->format('Y-m');
        });
    }

    public function fixa(): BelongsTo
    {
        return $this->belongsTo(DespesaFixa::class, 'despesa_fixa_id');
    }
}
