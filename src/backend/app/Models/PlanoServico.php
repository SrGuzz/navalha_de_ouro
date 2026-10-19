<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Model;

class PlanoServico extends Model
{
    protected $table = 'plano_servico';

    public $timestamps = false;

    protected $fillable = ['plano_id', 'servico_id', 'servico_nome', 'quantidade', 'professional_rule', 'benefit_version_id'];

    protected $casts = [
        'quantidade' => 'integer',
        'professional_rule' => 'array',
    ];
}
