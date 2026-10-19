<?php

namespace App\Models;

use App\Models\Concerns\BelongsToTenant;
use Illuminate\Database\Eloquent\Model;

/** Immutable service/quantity/professional terms; commercial billing remains separate. */
class PlanoBenefitVersion extends Model
{
    use BelongsToTenant;

    public const UPDATED_AT = null;

    protected $fillable = ['tenant_id', 'plano_id', 'number', 'items'];

    protected $casts = ['items' => 'array', 'number' => 'integer'];

    protected static function booted(): void
    {
        static::updating(fn () => throw new \LogicException('Benefit versions are immutable.'));
        static::deleting(fn () => throw new \LogicException('Benefit versions preserve contract history.'));
    }
}
