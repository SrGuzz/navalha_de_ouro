<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

/**
 * Marca persistente de idempotência dos lembretes: gravada quando o lembrete é
 * despachado, impede que rodar o Scheduler duas vezes reenvie o mesmo lembrete.
 */
return new class extends Migration
{
    public function up(): void
    {
        Schema::table('agendamentos', function (Blueprint $table) {
            $table->timestamp('lembrete_enviado_em')->nullable()->after('forma_pagamento');
        });
    }

    public function down(): void
    {
        Schema::table('agendamentos', function (Blueprint $table) {
            $table->dropColumn('lembrete_enviado_em');
        });
    }
};
