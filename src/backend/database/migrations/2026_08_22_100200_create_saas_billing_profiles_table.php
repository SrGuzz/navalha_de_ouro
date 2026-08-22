<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

/**
 * Customer do TENANT na conta Asaas DA PLATAFORMA (billing do SaaS). Persistido
 * para não recriar a cada mensalidade. Provider-agnostic: um tenant pode ter um
 * profile por provider (Asaas / Stripe / …). É domínio de plataforma — sem
 * escopo de tenant automático (consultado explicitamente por tenant_id).
 */
return new class extends Migration
{
    public function up(): void
    {
        Schema::create('saas_billing_profiles', function (Blueprint $table) {
            $table->string('id')->primary();
            $table->string('tenant_id')->index();
            $table->string('provider')->default('asaas');
            $table->string('provider_customer_id');
            $table->timestamps();

            $table->unique(['tenant_id', 'provider']);
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('saas_billing_profiles');
    }
};
