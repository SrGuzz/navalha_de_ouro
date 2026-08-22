<?php

namespace App\Models;

use App\Models\Concerns\BelongsToTenant;
use App\Models\Concerns\HasStringId;
use Illuminate\Database\Eloquent\Model;

/** Registro de auditoria de mudanças sensíveis dentro do tenant. */
class TenantAuditLog extends Model
{
    use BelongsToTenant;
    use HasStringId;

    public $timestamps = false;

    protected $table = 'tenant_audit_logs';

    protected $fillable = [
        'id', 'tenant_id', 'actor_user_id', 'action', 'target_type', 'target_id', 'metadata', 'created_at',
    ];

    protected $casts = [
        'metadata' => 'array',
        'created_at' => 'datetime',
    ];
}
