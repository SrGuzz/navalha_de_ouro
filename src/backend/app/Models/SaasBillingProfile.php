<?php

namespace App\Models;

use App\Models\Concerns\HasStringId;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;

/**
 * Customer do tenant na conta Asaas da PLATAFORMA. Domínio de plataforma (sem
 * escopo de tenant automático) — consultado explicitamente por tenant_id.
 */
class SaasBillingProfile extends Model
{
    use HasStringId;

    protected $table = 'saas_billing_profiles';

    protected $fillable = ['id', 'tenant_id', 'provider', 'provider_customer_id'];

    public function tenant(): BelongsTo
    {
        return $this->belongsTo(Tenant::class);
    }
}
