<?php

namespace App\Models;

use App\Models\Concerns\BelongsToTenant;
use App\Models\Concerns\HasStringId;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;

class ListaEspera extends Model
{
    use BelongsToTenant;
    use HasStringId;

    protected $table = 'lista_espera';

    /** Pedidos ainda em aberto (o cliente pode ser avisado de novo se perder a vaga). */
    public const ATIVOS = ['aguardando', 'avisado'];

    /** Faixas de início, em minutos do dia, de cada período. */
    public const PERIODOS = [
        'qualquer' => [0, 1440],
        'manha' => [0, 720],
        'tarde' => [720, 1080],
        'noite' => [1080, 1440],
    ];

    protected $fillable = [
        'id', 'tenant_id', 'cliente_id', 'servico_id', 'barbeiro_id', 'data',
        'periodo', 'observacao', 'status', 'avisado_em',
    ];

    protected $casts = [
        'data' => 'date:Y-m-d',
        'avisado_em' => 'datetime',
    ];

    public function cliente(): BelongsTo
    {
        return $this->belongsTo(Cliente::class);
    }

    public function servico(): BelongsTo
    {
        return $this->belongsTo(Servico::class)->withTrashed();
    }

    public function barbeiro(): BelongsTo
    {
        return $this->belongsTo(Barbeiro::class);
    }

    /** O horário (início em minutos) está dentro do período pedido? */
    public function aceitaInicio(int $inicioMin): bool
    {
        [$de, $ate] = self::PERIODOS[$this->periodo] ?? self::PERIODOS['qualquer'];

        return $inicioMin >= $de && $inicioMin < $ate;
    }
}
