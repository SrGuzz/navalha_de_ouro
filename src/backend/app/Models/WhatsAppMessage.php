<?php

namespace App\Models;

use App\Enums\WhatsAppMessageStatus;
use App\Models\Concerns\BelongsToTenant;
use App\Models\Concerns\HasStringId;
use Illuminate\Database\Eloquent\Model;

class WhatsAppMessage extends Model
{
    use BelongsToTenant;
    use HasStringId;

    protected $table = 'whatsapp_messages';

    protected $fillable = [
        'id', 'tenant_id', 'conversation_id', 'agendamento_id', 'provider',
        'account_type', 'provider_message_id', 'direction', 'template_name',
        'message_type', 'recipient', 'deduplication_key', 'status', 'sent_at', 'delivered_at',
        'read_at', 'failed_at', 'error_code',
    ];

    protected $casts = [
        'status' => WhatsAppMessageStatus::class,
        'sent_at' => 'datetime',
        'delivered_at' => 'datetime',
        'read_at' => 'datetime',
        'failed_at' => 'datetime',
    ];
}
