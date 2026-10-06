<?php

namespace App\Models;

use App\Enums\DomainProvisioningStatus;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;

class TenantDomainProvisioning extends Model
{
    protected $fillable = [
        'tenant_id', 'public_token_hash', 'status', 'failed_stage', 'attempts',
        'northflank_cname_target', 'cloudflare_record_id', 'last_error',
        'started_at', 'completed_at', 'failed_at', 'notification_sent_at',
    ];

    protected function casts(): array
    {
        return [
            'status' => DomainProvisioningStatus::class,
            'attempts' => 'integer',
            'started_at' => 'datetime',
            'completed_at' => 'datetime',
            'failed_at' => 'datetime',
            'notification_sent_at' => 'datetime',
        ];
    }

    public function tenant(): BelongsTo
    {
        return $this->belongsTo(Tenant::class);
    }
}
