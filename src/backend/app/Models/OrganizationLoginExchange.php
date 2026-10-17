<?php

namespace App\Models;

use App\Models\Concerns\HasStringId;
use Illuminate\Database\Eloquent\Model;

class OrganizationLoginExchange extends Model
{
    use HasStringId;

    protected $guarded = [];

    protected $hidden = ['intention_hash', 'state_hash', 'code_hash', 'code_challenge', 'source_token_id'];

    protected function casts(): array
    {
        return ['expires_at' => 'datetime', 'authorized_at' => 'datetime', 'consumed_at' => 'datetime'];
    }
}
