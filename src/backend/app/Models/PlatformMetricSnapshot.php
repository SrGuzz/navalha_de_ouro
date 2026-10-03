<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Model;

/** Foto diária dos indicadores da plataforma (domínio de plataforma, sem tenant). */
class PlatformMetricSnapshot extends Model
{
    protected $fillable = ['date', 'metrics'];

    protected $casts = [
        'date' => 'date:Y-m-d',
        'metrics' => 'array',
    ];
}
