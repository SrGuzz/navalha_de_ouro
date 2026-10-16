<?php

namespace App\Models;

use App\Models\Concerns\HasStringId;
use Illuminate\Database\Eloquent\Model;

/**
 * Mapeamento explícito, feito pelo dono da ORIGEM, de um serviço do plano para
 * um serviço local de outra unidade da mesma rede. Fica entre dois tenants, por
 * isso não tem TenantScope: toda consulta filtra `tenant_id` (origem) ou
 * `unidade_tenant_id` (filial) explicitamente.
 */
class PlanoServicoUnidade extends Model
{
    use HasStringId;

    protected $table = 'plano_servico_unidades';

    protected $fillable = ['id', 'tenant_id', 'plano_id', 'servico_origem_id', 'unidade_tenant_id', 'servico_local_id'];
}
