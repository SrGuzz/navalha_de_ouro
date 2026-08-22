<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

/**
 * Ciclo de vida dedicado dos lembretes — separado do histórico de mensagens
 * (whatsapp_messages). É a fonte da verdade para "este lembrete já foi enviado?".
 * O UNIQUE (tenant_id, agendamento_id, type, scheduled_for) impede materializar
 * o mesmo lembrete lógico duas vezes (idempotência entre execuções e entre dois
 * schedulers concorrentes).
 */
return new class extends Migration
{
    public function up(): void
    {
        Schema::create('appointment_reminders', function (Blueprint $table) {
            $table->string('id')->primary();
            $table->string('tenant_id')->index();
            $table->string('agendamento_id')->index();
            $table->string('type');                 // confirmation | reminder_24h | reminder_2h
            $table->timestamp('scheduled_for');     // instante-alvo de envio (UTC)
            $table->string('status')->default('scheduled');
            $table->unsignedInteger('attempts')->default(0);
            $table->timestamp('dispatched_at')->nullable();
            $table->timestamp('sent_at')->nullable();
            $table->timestamp('failed_at')->nullable();
            $table->string('last_error')->nullable();
            $table->timestamps();

            $table->unique(['tenant_id', 'agendamento_id', 'type', 'scheduled_for'], 'appointment_reminders_logico_unico');
            $table->index(['tenant_id', 'status']);
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('appointment_reminders');
    }
};
