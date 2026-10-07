<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;

/**
 * Pagamento da fatura SaaS por qualquer meio (PIX, boleto ou cartão), na MESMA
 * cobrança do Asaas. Separa:
 *  - issued_billing_type: forma na emissão (nunca muda);
 *  - billing_type: forma disponível agora na cobrança (pode mudar a pedido);
 *  - paid_billing_type (+ cartão): forma efetivamente usada, só do provider.
 *
 * Histórico por fatura em saas_invoice_events (trocas de forma, tentativas de
 * cartão, confirmação). Nunca guarda PAN, CVV ou token.
 *
 * Backfill: a troca de forma não existia antes, então a forma registrada até
 * aqui é a da emissão. Onde não havia informação, continua nula (desconhecida).
 */
return new class extends Migration
{
    public function up(): void
    {
        Schema::table('saas_invoices', function (Blueprint $table) {
            $table->string('issued_billing_type', 20)->nullable();
            $table->string('paid_card_brand', 30)->nullable();
            $table->string('paid_card_last4', 4)->nullable();
        });

        DB::table('saas_invoices')->whereNotNull('billing_type')->update(['issued_billing_type' => DB::raw('billing_type')]);

        Schema::create('saas_invoice_events', function (Blueprint $table) {
            $table->string('id')->primary();
            $table->string('tenant_id')->index();
            $table->string('saas_invoice_id');
            $table->string('type', 40);
            $table->string('from_method', 20)->nullable();
            $table->string('to_method', 20)->nullable();
            $table->string('card_brand', 30)->nullable();
            $table->string('card_last4', 4)->nullable();
            $table->string('actor_type', 20)->default('system');
            $table->string('actor_id')->nullable();
            $table->string('message', 200)->nullable();
            $table->timestamp('created_at')->nullable();

            $table->index(['saas_invoice_id', 'created_at']);
            $table->foreign('saas_invoice_id')->references('id')->on('saas_invoices')->cascadeOnDelete();
            $table->foreign('tenant_id')->references('id')->on('tenants')->restrictOnDelete();
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('saas_invoice_events');
        Schema::table('saas_invoices', function (Blueprint $table) {
            $table->dropColumn(['issued_billing_type', 'paid_card_brand', 'paid_card_last4']);
        });
    }
};
