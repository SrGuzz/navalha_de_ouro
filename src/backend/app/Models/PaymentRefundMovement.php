<?php

namespace App\Models;

use App\Models\Concerns\BelongsToTenant;
use App\Models\Concerns\HasStringId;
use Illuminate\Database\Eloquent\Model;

class PaymentRefundMovement extends Model
{
    use BelongsToTenant, HasStringId;

    protected $guarded = [];

    protected $casts = ['amount' => 'decimal:2', 'cumulative_amount' => 'decimal:2', 'observed_at' => 'datetime'];
}
