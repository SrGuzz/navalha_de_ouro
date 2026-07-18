<?php

namespace App\Models\Concerns;

use Illuminate\Support\Str;

/**
 * Chave primária string (permite IDs semânticos vindos do seed — 'b1', 'c1' —
 * e gera um ULID automaticamente para registros criados via API).
 */
trait HasStringId
{
    public function initializeHasStringId(): void
    {
        $this->keyType = 'string';
        $this->incrementing = false;
    }

    protected static function bootHasStringId(): void
    {
        static::creating(function ($model) {
            if (empty($model->getKey())) {
                $model->{$model->getKeyName()} = (string) Str::ulid();
            }
        });
    }
}
