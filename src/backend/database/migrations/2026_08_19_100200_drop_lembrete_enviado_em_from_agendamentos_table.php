<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

/**
 * A trava lembrete_enviado_em foi substituída pela tabela appointment_reminders
 * (ciclo de vida completo). Remove a coluna para não haver duas fontes da verdade.
 */
return new class extends Migration
{
    public function up(): void
    {
        Schema::table('agendamentos', function (Blueprint $table) {
            $table->dropColumn('lembrete_enviado_em');
        });
    }

    public function down(): void
    {
        Schema::table('agendamentos', function (Blueprint $table) {
            $table->timestamp('lembrete_enviado_em')->nullable()->after('forma_pagamento');
        });
    }
};
