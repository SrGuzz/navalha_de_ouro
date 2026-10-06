<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

/**
 * Programa de fidelidade configurável:
 *  - tenants.fidelidade_ativa: a barbearia oferece (ou não) o cartão de selos;
 *  - tenants.fidelidade_meta: quantos selos completam o cartão (antes fixo em 10);
 *  - servicos.conta_fidelidade: se concluir este serviço credita selo.
 *
 * Os padrões mantêm o comportamento anterior (programa ligado, 10 selos, todo
 * serviço conta). Desligar não apaga os selos já acumulados pelos clientes.
 */
return new class extends Migration
{
    public function up(): void
    {
        Schema::table('tenants', function (Blueprint $table) {
            $table->boolean('fidelidade_ativa')->default(true);
            $table->unsignedSmallInteger('fidelidade_meta')->default(10);
        });

        Schema::table('servicos', function (Blueprint $table) {
            $table->boolean('conta_fidelidade')->default(true);
        });
    }

    public function down(): void
    {
        Schema::table('servicos', function (Blueprint $table) {
            $table->dropColumn('conta_fidelidade');
        });

        Schema::table('tenants', function (Blueprint $table) {
            $table->dropColumn(['fidelidade_ativa', 'fidelidade_meta']);
        });
    }
};
