<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

/**
 * Quanto tempo antes do horário sai o lembrete pelo WhatsApp, escolhido pela
 * barbearia (minutos). null = o padrão do ambiente (WHATSAPP_REMINDER_LEAD_HOURS).
 */
return new class extends Migration
{
    public function up(): void
    {
        Schema::table('tenants', function (Blueprint $table) {
            $table->unsignedSmallInteger('lembrete_antecedencia_min')->nullable()->after('cancellation_limit_hours');
        });
    }

    public function down(): void
    {
        Schema::table('tenants', function (Blueprint $table) {
            $table->dropColumn('lembrete_antecedencia_min');
        });
    }
};
