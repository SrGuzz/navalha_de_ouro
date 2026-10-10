<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Support\Facades\DB;

/**
 * Profissional sem avaliações aparece com 5 estrelas; a primeira avaliação
 * real passa a ser a nota (média corrida: (5 × 0 + estrelas) / 1). Só ajusta
 * quem ainda não tem avaliação nenhuma — nenhuma nota real muda.
 */
return new class extends Migration
{
    public function up(): void
    {
        DB::table('barbeiros')->where('avaliacoes', 0)->where('nota_media', 0)->update(['nota_media' => 5]);
    }

    public function down(): void
    {
        DB::table('barbeiros')->where('avaliacoes', 0)->where('nota_media', 5)->update(['nota_media' => 0]);
    }
};
