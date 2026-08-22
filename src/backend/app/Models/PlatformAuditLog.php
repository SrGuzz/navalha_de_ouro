<?php

namespace App\Models;

use App\Models\Concerns\HasStringId;
use Illuminate\Database\Eloquent\Model;

/** Registro de auditoria administrativa da plataforma. */
class PlatformAuditLog extends Model
{
    use HasStringId;

    public $timestamps = false;

    protected $table = 'platform_audit_logs';

    protected $fillable = [
        'id', 'actor_user_id', 'action', 'target_type', 'target_id', 'metadata', 'created_at',
    ];

    protected $casts = [
        'metadata' => 'array',
        'created_at' => 'datetime',
    ];
}
