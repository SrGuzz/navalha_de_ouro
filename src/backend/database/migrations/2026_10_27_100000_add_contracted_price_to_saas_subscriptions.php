<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

/**
 * Valor combinado com a AW Code para uma barbearia: substitui o preço do plano
 * nas cobranças dela (null = preço do plano). Os recursos e limites continuam
 * vindo do plano. O histórico das mudanças fica em saas_billing_audit_logs.
 */
return new class extends Migration
{
    public function up(): void
    {
        Schema::table('saas_subscriptions', function (Blueprint $table) {
            $table->decimal('contracted_price', 10, 2)->nullable();
            $table->string('contracted_price_note', 500)->nullable();
            $table->timestamp('contracted_price_set_at')->nullable();
            $table->string('contracted_price_set_by')->nullable();
        });
    }

    public function down(): void
    {
        Schema::table('saas_subscriptions', function (Blueprint $table) {
            $table->dropColumn(['contracted_price', 'contracted_price_note', 'contracted_price_set_at', 'contracted_price_set_by']);
        });
    }
};
