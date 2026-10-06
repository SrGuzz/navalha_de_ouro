<?php

namespace App\Models;

use App\Models\Concerns\BelongsToTenant;
use App\Models\Concerns\HasStringId;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\SoftDeletes;

/**
 * Exclusão é LÓGICA (SoftDeletes): o serviço some das listagens, do agendamento
 * e dos planos, mas continua no banco para o histórico. Consultas de histórico
 * (relatórios, pagamento/comanda de agendamento já feito) usam withTrashed().
 */
class Servico extends Model
{
    use BelongsToTenant;
    use HasStringId;
    use SoftDeletes;

    protected $fillable = [
        'id', 'tenant_id', 'nome', 'duracao_min', 'preco', 'comissao_pct',
        'tipo', 'ativo', 'cobre_por_assinatura', 'conta_fidelidade',
    ];

    protected $casts = [
        'duracao_min' => 'integer',
        'preco' => 'float',
        'comissao_pct' => 'integer',
        'conta_fidelidade' => 'boolean',
        'ativo' => 'boolean',
        'cobre_por_assinatura' => 'boolean',
    ];
}
