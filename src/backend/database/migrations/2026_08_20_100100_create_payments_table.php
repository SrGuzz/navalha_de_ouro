<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

/**
 * Histórico financeiro do fluxo cliente → barbearia. Valores em decimal (nunca
 * float). `platform_fee`/`net_amount` já preveem split futuro sem migração. O
 * webhook é a fonte da verdade do `status`.
 */
return new class extends Migration
{
    public function up(): void
    {
        Schema::create('payments', function (Blueprint $table) {
            $table->string('id')->primary();
            $table->string('tenant_id')->index();
            $table->string('agendamento_id')->nullable()->index();
            $table->string('cliente_id')->nullable()->index();
            $table->string('payment_account_id')->nullable()->index();
            $table->string('provider')->default('asaas');
            $table->string('provider_payment_id')->nullable();
            $table->decimal('amount', 10, 2);
            $table->decimal('platform_fee', 10, 2)->default(0);
            $table->decimal('net_amount', 10, 2);
            $table->string('method')->default('pix');
            $table->string('status')->default('pending');
            $table->text('pix_payload')->nullable();     // copia e cola
            $table->text('pix_qr_code')->nullable();      // imagem base64 do QR
            $table->timestamp('expires_at')->nullable();
            $table->timestamp('paid_at')->nullable();
            $table->timestamp('cancelled_at')->nullable();
            $table->timestamp('refunded_at')->nullable();
            $table->timestamps();

            $table->index(['tenant_id', 'status']);
            // Idempotência/lookup do webhook por id do provider.
            $table->unique(['provider', 'provider_payment_id']);
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('payments');
    }
};
