<?php

namespace App\Models;

use App\Models\Concerns\HasStringId;
use Illuminate\Database\Eloquent\Model;

class OrganizationLoginGroup extends Model
{
    use HasStringId;

    protected $guarded = [];
}
