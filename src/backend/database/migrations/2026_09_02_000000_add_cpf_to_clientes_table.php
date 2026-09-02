<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

/**
 * CPF do cliente — obrigatório para gerar cobrança PIX no Asaas (que exige
 * CPF/CNPJ do pagador). Guardado só com os 11 dígitos (sem máscara). Nullable:
 * contas antigas e via Google começam sem, e completam no perfil.
 */
return new class extends Migration
{
    public function up(): void
    {
        Schema::table('clientes', function (Blueprint $table) {
            $table->string('cpf', 11)->nullable()->after('email');
        });
    }

    public function down(): void
    {
        Schema::table('clientes', function (Blueprint $table) {
            $table->dropColumn('cpf');
        });
    }
};
