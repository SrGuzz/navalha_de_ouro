<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

/**
 * PDV — Fase 3: o caixa (sessão de dinheiro do dia, um por barbearia).
 * - caixas: abertura com fundo inicial, fechamento com conferência.
 * - movimentos_caixa: sangrias (retiradas) e suprimentos (reforços).
 * - comanda_pagamentos.caixa_id: vincula o recebimento ao caixa aberto.
 */
return new class extends Migration
{
    public function up(): void
    {
        Schema::create('caixas', function (Blueprint $table) {
            $table->string('id')->primary();
            $table->string('tenant_id')->index();
            $table->string('aberto_por_nome');
            $table->decimal('valor_inicial', 10, 2)->default(0);
            $table->string('status')->default('aberto')->index(); // aberto | fechado
            $table->timestamp('aberto_em');
            $table->timestamp('fechado_em')->nullable();
            $table->string('fechado_por_nome')->nullable();
            $table->decimal('valor_informado', 10, 2)->nullable(); // dinheiro contado no fechamento
            $table->decimal('valor_esperado', 10, 2)->nullable();
            $table->decimal('diferenca', 10, 2)->nullable();
            $table->string('observacao')->nullable();
            $table->timestamps();
        });

        Schema::create('movimentos_caixa', function (Blueprint $table) {
            $table->string('id')->primary();
            $table->string('tenant_id')->index();
            $table->string('caixa_id')->index();
            $table->string('tipo'); // sangria | suprimento
            $table->decimal('valor', 10, 2);
            $table->string('motivo')->nullable();
            $table->string('criado_por_nome')->nullable();
            $table->timestamps();
        });

        Schema::table('comanda_pagamentos', function (Blueprint $table) {
            $table->string('caixa_id')->nullable()->index()->after('comanda_id');
        });
    }

    public function down(): void
    {
        Schema::table('comanda_pagamentos', function (Blueprint $table) {
            $table->dropColumn('caixa_id');
        });
        Schema::dropIfExists('movimentos_caixa');
        Schema::dropIfExists('caixas');
    }
};
