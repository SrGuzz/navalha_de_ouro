<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

/**
 * Log de eventos de webhook para IDEMPOTÊNCIA. É GLOBAL (não tem escopo de
 * tenant): o webhook roda fora do ResolveTenant e o tenant é resolvido pelo
 * pagamento. `dedup_key` = id do evento do provider (quando houver) ou um hash
 * do conteúdo relevante — o UNIQUE impede processar o mesmo evento duas vezes.
 * NÃO guardamos payload sensível, só uma referência.
 */
return new class extends Migration
{
    public function up(): void
    {
        Schema::create('payment_webhook_events', function (Blueprint $table) {
            $table->string('id')->primary();
            $table->string('provider')->default('asaas');
            $table->string('provider_event_id')->nullable();
            $table->string('event_type')->nullable();
            $table->string('payment_id')->nullable()->index();  // nosso Payment
            $table->string('dedup_key');
            $table->timestamp('processed_at')->nullable();
            $table->timestamps();

            $table->unique(['provider', 'dedup_key']);
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('payment_webhook_events');
    }
};
