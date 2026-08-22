<?php

namespace App\Models;

use App\Models\Concerns\BelongsToTenant;
use App\Models\Concerns\HasStringId;
use Illuminate\Database\Eloquent\Model;

class WhatsAppConversation extends Model
{
    use BelongsToTenant;
    use HasStringId;

    protected $table = 'whatsapp_conversations';

    protected $fillable = [
        'id', 'tenant_id', 'cliente_id', 'agendamento_id', 'phone_number',
        'status', 'context_type', 'context_id', 'last_message_at',
    ];

    protected $casts = [
        'last_message_at' => 'datetime',
    ];
}
