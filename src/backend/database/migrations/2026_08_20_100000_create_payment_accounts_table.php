<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

/**
 * Conta que a barbearia usa para RECEBER pagamentos (fluxo cliente → barbearia).
 * `provider_account_id` é o identificador não-secreto da conta/subconta/wallet no
 * provider. `access_token` (cifrado, oculto) só é preenchido quando o tenant traz
 * a própria chave; no modelo de subconta com split o token individual é dispensável.
 */
return new class extends Migration
{
    public function up(): void
    {
        Schema::create('payment_accounts', function (Blueprint $table) {
            $table->string('id')->primary();
            $table->string('tenant_id')->index();
            $table->string('provider')->default('asaas');
            $table->string('provider_account_id')->nullable(); // wallet/subconta (não-secreto)
            $table->text('access_token')->nullable();           // cifrado no model; nunca exposto
            $table->string('status')->default('active');
            $table->boolean('pix_enabled')->default(true);
            $table->boolean('credit_card_enabled')->default(false);
            $table->boolean('boleto_enabled')->default(false);
            $table->timestamps();

            $table->index(['tenant_id', 'provider']);
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('payment_accounts');
    }
};
