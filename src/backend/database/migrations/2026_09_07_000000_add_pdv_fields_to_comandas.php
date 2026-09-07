<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

/**
 * PDV — Fase 1: permite operar a comanda de verdade.
 * - comandas: vínculo opcional ao agendamento de origem e marca de fechamento.
 * - comanda_itens: quantidade e referência ao serviço/produto (para baixar estoque).
 */
return new class extends Migration
{
    public function up(): void
    {
        Schema::table('comandas', function (Blueprint $table) {
            $table->string('agendamento_id')->nullable()->after('barbeiro_nome');
            $table->timestamp('fechada_em')->nullable()->after('status');
        });

        Schema::table('comanda_itens', function (Blueprint $table) {
            $table->unsignedInteger('quantidade')->default(1)->after('tipo');
            $table->string('servico_id')->nullable()->after('quantidade');
            $table->string('produto_id')->nullable()->after('servico_id');
        });
    }

    public function down(): void
    {
        Schema::table('comandas', function (Blueprint $table) {
            $table->dropColumn(['agendamento_id', 'fechada_em']);
        });

        Schema::table('comanda_itens', function (Blueprint $table) {
            $table->dropColumn(['quantidade', 'servico_id', 'produto_id']);
        });
    }
};
