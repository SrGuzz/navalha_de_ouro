<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

/**
 * Vínculo entre um cliente (Cliente) e o "customer" que ele tem em CADA provider,
 * sem sujar a tabela `clientes` e preservando o multi-provider:
 *
 *   Cliente ── CustomerPaymentProfile ── PaymentAccount ── customer no Asaas
 *
 * Um mesmo cliente pode ter perfis distintos por provider (Asaas/Mercado Pago/…).
 * Isolado por tenant. O UNIQUE impede recriar o mesmo vínculo.
 */
return new class extends Migration
{
    public function up(): void
    {
        Schema::create('customer_payment_profiles', function (Blueprint $table) {
            $table->string('id')->primary();
            $table->string('tenant_id')->index();
            $table->string('cliente_id')->index();
            $table->string('payment_account_id')->index();
            $table->string('provider')->default('asaas');
            $table->string('provider_customer_id');
            $table->timestamps();

            $table->unique(
                ['tenant_id', 'cliente_id', 'payment_account_id', 'provider'],
                'customer_payment_profiles_vinculo_unico',
            );
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('customer_payment_profiles');
    }
};
