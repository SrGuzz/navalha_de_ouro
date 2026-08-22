<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

/**
 * Reagendamento invalida lembretes antigos (status = cancelled) preservando o
 * histórico para auditoria. cancelled_at registra quando.
 */
return new class extends Migration
{
    public function up(): void
    {
        Schema::table('appointment_reminders', function (Blueprint $table) {
            $table->timestamp('cancelled_at')->nullable()->after('failed_at');
        });
    }

    public function down(): void
    {
        Schema::table('appointment_reminders', function (Blueprint $table) {
            $table->dropColumn('cancelled_at');
        });
    }
};
