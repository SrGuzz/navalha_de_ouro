<?php

namespace App\Models;

use App\Models\Concerns\BelongsToTenant;
use App\Models\Concerns\HasStringId;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\HasMany;

class PaymentRefundOperation extends Model
{
    use BelongsToTenant, HasStringId;

    protected $guarded = [];

    protected $casts = [
        'amount' => 'decimal:2', 'confirmed_amount' => 'decimal:2', 'legacy_accounted_amount' => 'decimal:2',
        'legacy' => 'boolean', 'needs_verification' => 'boolean', 'intent' => 'array', 'attempts' => 'array', 'evidence' => 'array',
        'requested_at' => 'datetime', 'accepted_at' => 'datetime', 'completed_at' => 'datetime',
        'checked_at' => 'datetime', 'finalized_at' => 'datetime', 'legacy_refunded_at' => 'datetime',
    ];

    public function movements(): HasMany
    {
        return $this->hasMany(PaymentRefundMovement::class, 'operation_id');
    }
}
