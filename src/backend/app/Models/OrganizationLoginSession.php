<?php

namespace App\Models;

use App\Models\Concerns\HasStringId;
use Illuminate\Database\Eloquent\Model;

class OrganizationLoginSession extends Model
{
    use HasStringId;

    protected $guarded = [];

    protected $hidden = ['root_token_id'];

    protected function casts(): array
    {
        return ['expires_at' => 'datetime', 'revoked_at' => 'datetime'];
    }
}
