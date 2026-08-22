<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

/**
 * Idempotência dos webhooks de BILLING SaaS — separado de payment_webhook_events
 * (domínio cliente → barbearia). UNIQUE(provider, dedup_key) impede reprocessar
 * o mesmo evento. Não guarda payload sensível.
 */
return new class extends Migration
{
    public function up(): void
    {
        Schema::create('saas_billing_webhook_events', function (Blueprint $table) {
            $table->string('id')->primary();
            $table->string('provider')->default('asaas');
            $table->string('provider_event_id')->nullable();
            $table->string('event_type')->nullable();
            $table->string('saas_invoice_id')->nullable()->index();
            $table->string('dedup_key');
            $table->timestamp('processed_at')->nullable();
            $table->timestamps();

            $table->unique(['provider', 'dedup_key']);
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('saas_billing_webhook_events');
    }
};
