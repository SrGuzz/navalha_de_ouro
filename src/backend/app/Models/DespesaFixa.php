<?php

namespace App\Models;

use App\Models\Concerns\BelongsToTenant;
use App\Models\Concerns\HasStringId;
use Carbon\CarbonImmutable;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\HasMany;

/**
 * Despesa que se repete todo mês (aluguel, internet…). Não entra no lucro
 * sozinha: é lançada no mês (vira uma Despesa) com um clique, no dia dela.
 */
class DespesaFixa extends Model
{
    use BelongsToTenant;
    use HasStringId;

    protected $table = 'despesas_fixas';

    protected $fillable = ['id', 'tenant_id', 'descricao', 'categoria', 'valor', 'dia', 'forma', 'ativa'];

    protected $casts = [
        'valor' => 'float',
        'dia' => 'integer',
        'ativa' => 'boolean',
    ];

    public function lancamentos(): HasMany
    {
        return $this->hasMany(Despesa::class, 'despesa_fixa_id');
    }

    /** O dia dela no mês "2026-02": dia 31 cai no último dia do mês. */
    public function dataEm(string $mes): string
    {
        $inicio = CarbonImmutable::parse($mes.'-01');

        return $inicio->setDay(min($this->dia, $inicio->daysInMonth))->toDateString();
    }
}
