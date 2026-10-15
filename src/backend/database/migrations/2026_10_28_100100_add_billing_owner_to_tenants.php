<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

/**
 * A matriz paga as filiais: saas_billing_owner_id aponta a unidade cuja
 * assinatura da plataforma cobre esta (null = paga a própria). Acesso, recursos
 * e limites da filial coberta vêm do plano da matriz; os limites continuam
 * contados por unidade.
 *
 * saas_gerenciado_em marca a unidade que já foi coberta alguma vez: sem
 * assinatura, ela nunca volta ao acesso livre de quem nunca teve cobrança.
 *
 * Aditiva: duas colunas nullable. A versão anterior do app as ignora.
 */
return new class extends Migration
{
    public function up(): void
    {
        Schema::table('tenants', function (Blueprint $table) {
            $table->string('saas_billing_owner_id')->nullable()->index();
            $table->foreign('saas_billing_owner_id')->references('id')->on('tenants')->restrictOnDelete();
            $table->timestamp('saas_gerenciado_em')->nullable();
        });
    }

    public function down(): void
    {
        Schema::table('tenants', function (Blueprint $table) {
            $table->dropForeign(['saas_billing_owner_id']);
            $table->dropIndex(['saas_billing_owner_id']);
            $table->dropColumn(['saas_billing_owner_id', 'saas_gerenciado_em']);
        });
    }
};
