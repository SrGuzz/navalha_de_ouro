<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

/**
 * Modo do painel de cada pessoa da equipe (escuro, claro ou automático — segue
 * o aparelho). Preferência pessoal: não depende do tema que a barbearia escolheu
 * para o site. Padrão = escuro (o painel de hoje).
 */
return new class extends Migration
{
    public function up(): void
    {
        Schema::table('users', function (Blueprint $table) {
            $table->string('tema_painel', 12)->default('escuro');
        });
    }

    public function down(): void
    {
        Schema::table('users', function (Blueprint $table) {
            $table->dropColumn('tema_painel');
        });
    }
};
