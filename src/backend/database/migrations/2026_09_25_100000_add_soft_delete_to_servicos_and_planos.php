<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

/**
 * "Excluir" serviço/plano é LÓGICO: o registro fica no banco (deleted_at) e some
 * do sistema, preservando o histórico (agendamentos, comandas, relatórios e
 * assinaturas antigas continuam apontando para ele).
 *
 * Planos ganham também `ativo`: um plano desativado sai do site e não aceita
 * novas assinaturas, mas os assinantes atuais continuam normalmente.
 */
return new class extends Migration
{
    public function up(): void
    {
        Schema::table('servicos', function (Blueprint $table) {
            $table->softDeletes();
        });

        Schema::table('planos', function (Blueprint $table) {
            $table->boolean('ativo')->default(true)->after('beneficios_extras');
            $table->softDeletes();
        });
    }

    public function down(): void
    {
        Schema::table('planos', function (Blueprint $table) {
            $table->dropSoftDeletes();
            $table->dropColumn('ativo');
        });

        Schema::table('servicos', function (Blueprint $table) {
            $table->dropSoftDeletes();
        });
    }
};
