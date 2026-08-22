<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

/**
 * Configurações de AGENDAMENTO por tenant (regras importantes em colunas — não
 * num JSON solto). Complementam as de pagamento (Fase E).
 */
return new class extends Migration
{
    public function up(): void
    {
        Schema::table('tenants', function (Blueprint $table) {
            $table->unsignedInteger('min_advance_minutes')->default(0);   // antecedência mínima
            $table->unsignedInteger('max_advance_days')->default(60);      // antecedência máxima
            $table->unsignedInteger('slot_minutes')->default(30);          // granularidade dos horários
            $table->boolean('allow_cancellation')->default(true);
            $table->unsignedInteger('cancellation_limit_hours')->default(2);
            $table->boolean('allow_reschedule')->default(true);
            $table->boolean('allow_no_preference')->default(true);         // "sem preferência" de barbeiro
            $table->boolean('require_verified_phone')->default(false);
        });
    }

    public function down(): void
    {
        Schema::table('tenants', function (Blueprint $table) {
            $table->dropColumn([
                'min_advance_minutes', 'max_advance_days', 'slot_minutes', 'allow_cancellation',
                'cancellation_limit_hours', 'allow_reschedule', 'allow_no_preference', 'require_verified_phone',
            ]);
        });
    }
};
