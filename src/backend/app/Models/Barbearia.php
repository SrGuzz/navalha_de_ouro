<?php

namespace App\Models;

use App\Models\Concerns\HasStringId;
use Illuminate\Database\Eloquent\Model;

class Barbearia extends Model
{
    use HasStringId;

    protected $table = 'barbearias';

    protected $fillable = ['id', 'nome', 'cnpj', 'whatsapp', 'endereco'];
}
