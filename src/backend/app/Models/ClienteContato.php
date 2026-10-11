<?php

namespace App\Models;

use App\Models\Concerns\BelongsToTenant;
use App\Models\Concerns\HasStringId;
use Illuminate\Database\Eloquent\Model;

/**
 * A equipe chamou o cliente de volta (Relatórios › Clientes › Chame de volta):
 * por WhatsApp, ligação ou outro meio. Só registra que houve o contato — o
 * texto da conversa não passa pelo sistema.
 */
class ClienteContato extends Model
{
    use BelongsToTenant;
    use HasStringId;

    public const CANAIS = ['whatsapp', 'telefone', 'outro'];

    public const UPDATED_AT = null;

    protected $table = 'clientes_contatos';

    protected $fillable = ['id', 'tenant_id', 'cliente_id', 'user_id', 'canal'];
}
