<?php

namespace App\Models;

use App\Models\Concerns\BelongsToTenant;
use App\Models\Concerns\HasStringId;
use Illuminate\Database\Eloquent\Model;

/**
 * Tema personalizado da galeria (Configurações › Aparência do site): nome,
 * modo (escuro/claro/automático) e cor de destaque. Salvar não publica — ver
 * App\Support\Tenant\TemasDoSite.
 */
class TemaSite extends Model
{
    use BelongsToTenant;
    use HasStringId;

    protected $table = 'temas_site';

    protected $fillable = ['id', 'tenant_id', 'nome', 'tema', 'cor_destaque'];
}
