<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

/**
 * Conexão da conta Asaas pelo próprio dono (Configurações › Integrações).
 *
 * Cada conta recebe um webhook próprio no Asaas, autenticado por um token só
 * dela (cifrado). Assim a barbearia nunca conhece o token de outra e um evento
 * só mexe nos pagamentos da barbearia dona da conta. Colunas novas e nulas:
 * contas existentes continuam como estavam (webhook global da plataforma).
 */
return new class extends Migration
{
    public function up(): void
    {
        Schema::table('payment_accounts', function (Blueprint $table) {
            $table->string('environment', 20)->nullable()->after('provider'); // sandbox | production
            $table->string('account_name', 160)->nullable()->after('provider_account_id');
            $table->string('account_email', 160)->nullable()->after('account_name');
            $table->string('webhook_id')->nullable()->after('access_token');
            $table->text('webhook_token')->nullable()->after('webhook_id'); // cifrado no model; nunca exposto
            $table->timestamp('connected_at')->nullable()->after('boleto_enabled');
            $table->unsignedBigInteger('connected_by')->nullable()->after('connected_at'); // ator: sem FK, como na auditoria
        });
    }

    public function down(): void
    {
        Schema::table('payment_accounts', function (Blueprint $table) {
            $table->dropColumn([
                'environment', 'account_name', 'account_email', 'webhook_id', 'webhook_token', 'connected_at', 'connected_by',
            ]);
        });
    }
};
