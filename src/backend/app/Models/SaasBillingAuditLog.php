<?php

namespace App\Models;

use App\Models\Concerns\HasStringId;
use Illuminate\Database\Eloquent\Model;

/** Registro de auditoria do billing SaaS. */
class SaasBillingAuditLog extends Model
{
    use HasStringId;

    public $timestamps = false;

    protected $table = 'saas_billing_audit_logs';

    protected $fillable = [
        'id', 'tenant_id', 'saas_subscription_id', 'event', 'actor_type', 'actor_id', 'meta', 'created_at',
    ];

    protected $casts = [
        'meta' => 'array',
        'created_at' => 'datetime',
    ];
}
