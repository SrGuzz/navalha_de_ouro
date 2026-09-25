<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

/**
 * O ciclo de uso do plano passa a contar a partir do PAGAMENTO: cada cobrança
 * confirmada no Asaas abre um novo ciclo. Guardamos a data da confirmação e o
 * id da cobrança (para o mesmo pagamento não reabrir o ciclo quando o Asaas
 * manda CONFIRMED e depois RECEIVED — no cartão, o RECEIVED chega ~30 dias
 * depois, na liquidação).
 */
return new class extends Migration
{
    public function up(): void
    {
        Schema::table('assinaturas', function (Blueprint $table) {
            $table->date('ciclo_pago_em')->nullable()->after('next_due_date');
            $table->string('ciclo_pagamento_id')->nullable()->after('ciclo_pago_em');
        });
    }

    public function down(): void
    {
        Schema::table('assinaturas', function (Blueprint $table) {
            $table->dropColumn(['ciclo_pago_em', 'ciclo_pagamento_id']);
        });
    }
};
