<?php

namespace App\Models;

use App\Models\Concerns\HasStringId;
use Illuminate\Database\Eloquent\Model;

class Avaliacao extends Model
{
    use HasStringId;

    protected $table = 'avaliacoes';

    protected $fillable = [
        'id', 'cliente_id', 'agendamento_id', 'barbeiro_id', 'estrelas', 'comentario',
    ];

    protected $casts = [
        'estrelas' => 'integer',
    ];
}
