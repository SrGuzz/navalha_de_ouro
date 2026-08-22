<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

/**
 * Conversas — essenciais para a conta CENTRAL compartilhada: o mesmo telefone
 * pode ter agendamentos em tenants diferentes, então o contexto (tenant +
 * agendamento) nunca é inferido só pelo número.
 */
return new class extends Migration
{
    public function up(): void
    {
        Schema::create('whatsapp_conversations', function (Blueprint $table) {
            $table->string('id')->primary();
            $table->string('tenant_id')->index();
            $table->string('cliente_id')->nullable()->index();
            $table->string('agendamento_id')->nullable()->index();
            $table->string('phone_number');
            $table->string('status')->nullable();
            $table->string('context_type')->nullable();
            $table->string('context_id')->nullable();
            $table->timestamp('last_message_at')->nullable();
            $table->timestamps();

            $table->index(['tenant_id', 'phone_number']);
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('whatsapp_conversations');
    }
};
