<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

/**
 * Cobranças da assinatura do CLIENTE (Plano Clube, cliente → barbearia). Até
 * aqui o webhook só mudava o status da assinatura e não guardava a cobrança:
 * sem isso o cliente não tinha histórico (extrato). Separada de `payments`
 * (agendamentos) e de `saas_invoices` (mensalidade da plataforma).
 *
 * Nada é cobrado por esta migration; cobranças anteriores podem ser
 * recuperadas do Asaas com `php artisan memberships:sync-charges`.
 */
return new class extends Migration
{
    public function up(): void
    {
        Schema::create('assinatura_cobrancas', function (Blueprint $table) {
            $table->string('id')->primary();
            $table->string('tenant_id')->index();
            $table->string('assinatura_id')->index();
            $table->string('cliente_id')->index();
            $table->string('provider')->default('asaas');
            $table->string('provider_payment_id');
            // Snapshot do plano no momento da cobrança (o plano pode mudar depois).
            $table->string('plano_nome')->nullable();
            $table->decimal('amount', 10, 2);
            $table->string('status')->default('pending');
            $table->string('method', 20)->nullable();
            $table->date('due_date')->nullable();
            $table->timestamp('paid_at')->nullable();
            $table->timestamp('refunded_at')->nullable();
            $table->timestamps();

            $table->unique(['provider', 'provider_payment_id']);
            $table->index(['tenant_id', 'cliente_id', 'due_date']);

            $table->foreign('tenant_id')->references('id')->on('tenants')->restrictOnDelete();
            $table->foreign('assinatura_id')->references('id')->on('assinaturas')->restrictOnDelete();
            $table->foreign('cliente_id')->references('id')->on('clientes')->restrictOnDelete();
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('assinatura_cobrancas');
    }
};
