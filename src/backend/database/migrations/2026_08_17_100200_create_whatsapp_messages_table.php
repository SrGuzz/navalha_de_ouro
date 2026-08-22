<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

/**
 * Log de TODAS as mensagens (auditoria, franquia por plano, cobrança futura,
 * relatórios, troubleshooting). Toda mensagem — inclusive as enviadas pela conta
 * central compartilhada — carrega o tenant que a originou.
 */
return new class extends Migration
{
    public function up(): void
    {
        Schema::create('whatsapp_messages', function (Blueprint $table) {
            $table->string('id')->primary();
            $table->string('tenant_id')->index();
            $table->string('conversation_id')->nullable()->index();
            $table->string('agendamento_id')->nullable()->index();
            $table->string('provider')->default('meta');
            $table->string('account_type'); // platform | tenant
            $table->string('provider_message_id')->nullable();
            $table->string('direction'); // outbound | inbound
            $table->string('template_name')->nullable();
            $table->string('message_type')->nullable(); // template | text
            $table->string('recipient');
            $table->string('status');
            $table->timestamp('sent_at')->nullable();
            $table->timestamp('delivered_at')->nullable();
            $table->timestamp('read_at')->nullable();
            $table->timestamp('failed_at')->nullable();
            $table->string('error_code')->nullable();
            $table->timestamps();

            $table->index(['tenant_id', 'status']);
            // Idempotência: o mesmo provider_message_id não entra duas vezes
            // (nulos múltiplos são permitidos para outbound ainda sem id).
            $table->unique(['provider', 'provider_message_id']);
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('whatsapp_messages');
    }
};
