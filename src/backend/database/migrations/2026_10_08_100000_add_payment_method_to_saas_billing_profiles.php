<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

/**
 * Forma de pagamento e dados de cobrança da MENSALIDADE (barbearia → plataforma).
 * Separado da carteira de cartões dos clientes da barbearia (customer_cards) e
 * da conta de recebimento (payment_accounts).
 *
 * Contratos existentes ficam como estavam: a preferência inicial é PIX, que é
 * exatamente o billingType das assinaturas remotas já criadas — nada é cobrado
 * nem alterado no provedor por esta migration.
 */
return new class extends Migration
{
    public function up(): void
    {
        Schema::table('saas_billing_profiles', function (Blueprint $table) {
            // O perfil pode existir antes do customer remoto (preferência escolhida
            // no cadastro, antes de qualquer chamada ao Asaas).
            $table->string('provider_customer_id')->nullable()->change();

            $table->string('billing_type', 20)->default('PIX')->after('provider_customer_id');

            // Cartão da recorrência: só o token do Asaas (cifrado) + bandeira e
            // últimos 4 dígitos. PAN/CVV nunca são persistidos.
            $table->text('card_token')->nullable();
            $table->string('card_brand', 30)->nullable();
            $table->string('card_last4', 4)->nullable();
            $table->timestamp('card_authorized_at')->nullable();
            $table->text('card_authorized_ip')->nullable(); // cifrado; o Asaas exige o IP de quem autorizou ao usar o token

            // Dados do responsável pela cobrança (exigidos pelo Asaas).
            $table->string('billing_name', 120)->nullable();
            $table->string('billing_email', 120)->nullable();
            $table->text('billing_cpf_cnpj')->nullable(); // cifrado
            $table->string('billing_postal_code', 9)->nullable();
            $table->string('billing_address_number', 20)->nullable();
            $table->string('billing_phone', 20)->nullable();
        });
    }

    public function down(): void
    {
        Schema::table('saas_billing_profiles', function (Blueprint $table) {
            $table->dropColumn([
                'billing_type', 'card_token', 'card_brand', 'card_last4', 'card_authorized_at', 'card_authorized_ip',
                'billing_name', 'billing_email', 'billing_cpf_cnpj', 'billing_postal_code', 'billing_address_number', 'billing_phone',
            ]);
        });
    }
};
