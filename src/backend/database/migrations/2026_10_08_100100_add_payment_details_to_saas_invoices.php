<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

/**
 * Detalhes de cada fatura SaaS como o provedor informou: forma PREVISTA na
 * emissão, forma EFETIVA do pagamento, links de pagamento e competência. Faturas
 * antigas ficam com esses campos vazios (não são deduzidos da preferência atual).
 */
return new class extends Migration
{
    public function up(): void
    {
        Schema::table('saas_invoices', function (Blueprint $table) {
            $table->string('billing_type', 20)->nullable()->after('amount');
            $table->string('paid_billing_type', 20)->nullable()->after('billing_type');
            $table->string('invoice_url', 500)->nullable();
            $table->string('bank_slip_url', 500)->nullable();
            $table->date('period_start')->nullable();
            $table->date('period_end')->nullable();
            $table->timestamp('refunded_at')->nullable();

            // Cobrança no cartão disparada pelo painel: estado da TENTATIVA (não é
            // o status financeiro). "verifying" = resultado incerto, reconciliar
            // antes de permitir outra tentativa.
            $table->string('card_charge_state', 20)->nullable();
            $table->timestamp('card_charge_attempted_at')->nullable();
            $table->string('card_charge_error', 200)->nullable();
        });
    }

    public function down(): void
    {
        Schema::table('saas_invoices', function (Blueprint $table) {
            $table->dropColumn([
                'billing_type', 'paid_billing_type', 'invoice_url', 'bank_slip_url', 'period_start', 'period_end',
                'refunded_at', 'card_charge_state', 'card_charge_attempted_at', 'card_charge_error',
            ]);
        });
    }
};
