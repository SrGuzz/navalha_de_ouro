<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

/**
 * Quem e quando editou por último as notas internas da ficha do cliente
 * (`observacoes`). Nome guardado como texto: a nota continua legível mesmo
 * que o usuário da equipe seja removido depois.
 */
return new class extends Migration
{
    public function up(): void
    {
        Schema::table('clientes', function (Blueprint $table) {
            $table->timestamp('observacoes_atualizadas_em')->nullable();
            $table->string('observacoes_atualizadas_por', 120)->nullable();
        });
    }

    public function down(): void
    {
        Schema::table('clientes', function (Blueprint $table) {
            $table->dropColumn(['observacoes_atualizadas_em', 'observacoes_atualizadas_por']);
        });
    }
};
