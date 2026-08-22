<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

/**
 * Política de pagamento por tenant (não hardcoded p/ todos). Controla se há
 * pagamento online, se exige sinal (fixo/percentual), auto-confirmação após pago
 * e validade da cobrança.
 */
return new class extends Migration
{
    public function up(): void
    {
        Schema::table('tenants', function (Blueprint $table) {
            $table->boolean('online_payment_enabled')->default(false);
            $table->boolean('require_deposit')->default(false);
            $table->string('deposit_type')->default('fixed'); // fixed | percentage
            $table->decimal('deposit_value', 10, 2)->default(0);
            $table->boolean('auto_confirm_after_payment')->default(true);
            $table->unsignedInteger('payment_expiration_minutes')->default(30);
        });
    }

    public function down(): void
    {
        Schema::table('tenants', function (Blueprint $table) {
            $table->dropColumn([
                'online_payment_enabled', 'require_deposit', 'deposit_type',
                'deposit_value', 'auto_confirm_after_payment', 'payment_expiration_minutes',
            ]);
        });
    }
};
