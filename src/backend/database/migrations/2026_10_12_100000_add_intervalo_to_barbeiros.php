<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

/**
 * Intervalo diário do profissional (ex.: almoço). Opcional e incremental: sem
 * intervalo, a escala segue como antes.
 */
return new class extends Migration
{
    public function up(): void
    {
        Schema::table('barbeiros', function (Blueprint $table) {
            $table->unsignedSmallInteger('intervalo_inicio_min')->nullable()->after('fim_min');
            $table->unsignedSmallInteger('intervalo_fim_min')->nullable()->after('intervalo_inicio_min');
        });
    }

    public function down(): void
    {
        Schema::table('barbeiros', function (Blueprint $table) {
            $table->dropColumn(['intervalo_inicio_min', 'intervalo_fim_min']);
        });
    }
};
