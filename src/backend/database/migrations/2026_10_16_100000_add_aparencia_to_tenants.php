<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

/**
 * Aparência do site da barbearia: tema (escuro, claro ou automático — segue o
 * celular de cada visitante) e cor de destaque. Padrão = o visual atual
 * (escuro + dourado); nenhuma barbearia existente muda.
 */
return new class extends Migration
{
    public function up(): void
    {
        Schema::table('tenants', function (Blueprint $table) {
            $table->string('tema_site', 12)->default('escuro');
            $table->string('cor_destaque', 7)->nullable(); // #rrggbb; null = dourado padrão
        });
    }

    public function down(): void
    {
        Schema::table('tenants', function (Blueprint $table) {
            $table->dropColumn(['tema_site', 'cor_destaque']);
        });
    }
};
