<?php

namespace App\Models;

use App\Models\Concerns\HasStringId;
use App\Support\Expediente;
use Illuminate\Database\Eloquent\Model;

class Barbearia extends Model
{
    use HasStringId;

    protected $table = 'barbearias';

    protected $fillable = ['id', 'nome', 'cnpj', 'whatsapp', 'endereco', 'horarios'];

    protected $casts = [
        'horarios' => 'array',
    ];

    /**
     * Funcionamento de um dia da semana (0 = domingo). Cai no padrão quando a
     * unidade ainda não tem horários gravados.
     *
     * @return array{aberto: bool, inicioMin: int, fimMin: int}
     */
    public function horarioDoDia(int $diaSemana): array
    {
        $horarios = $this->horarios ?: Expediente::horariosPadrao();

        $dia = $horarios[$diaSemana] ?? null;

        if (! is_array($dia)) {
            return Expediente::horariosPadrao()[$diaSemana];
        }

        return [
            'aberto' => (bool) ($dia['aberto'] ?? false),
            'inicioMin' => (int) ($dia['inicioMin'] ?? 480),
            'fimMin' => (int) ($dia['fimMin'] ?? 1200),
        ];
    }
}
