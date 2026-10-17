<?php

namespace App\Models;

use App\Models\Concerns\HasStringId;
use Illuminate\Database\Eloquent\Model;

class OrganizationLoginBinding extends Model
{
    use HasStringId;

    protected $guarded = [];

    protected $hidden = ['evidencia'];

    protected function casts(): array
    {
        return ['granted_at' => 'datetime', 'revoked_at' => 'datetime'];
    }
}
