<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

/**
 * - assinaturas.ciclo_pago_ate: fim (exclusivo) do período coberto pela
 *   cobrança que abriu o ciclo, gravado no pagamento com o ciclo cobrado. Trocar
 *   o ciclo do plano depois não aumenta nem encurta o que já foi pago. Estorno
 *   da cobrança zera o período (ciclo_pago_ate = ciclo_pago_em).
 * - agendamentos.devolvido_em: o valor pago já voltou ao cliente (estorno ou
 *   crédito); reabrir/cancelar de novo ou excluir não devolve outra vez.
 */
return new class extends Migration
{
    public function up(): void
    {
        Schema::table('assinaturas', function (Blueprint $table) {
            $table->date('ciclo_pago_ate')->nullable();
        });
        Schema::table('agendamentos', function (Blueprint $table) {
            $table->timestamp('devolvido_em')->nullable();
        });
    }

    public function down(): void
    {
        Schema::table('assinaturas', function (Blueprint $table) {
            $table->dropColumn('ciclo_pago_ate');
        });
        Schema::table('agendamentos', function (Blueprint $table) {
            $table->dropColumn('devolvido_em');
        });
    }
};
