<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

/**
 * Cobrança extra avulsa (consultoria, implantação…): fatura da plataforma sem
 * assinatura. Não renova o período nem bloqueia o acesso por atraso. As
 * mensalidades continuam com purpose 'subscription'.
 */
return new class extends Migration
{
    public function up(): void
    {
        Schema::table('saas_invoices', function (Blueprint $table) {
            $table->string('purpose', 20)->default('subscription');
            $table->string('description', 255)->nullable();
        });
        Schema::table('saas_invoices', function (Blueprint $table) {
            $table->string('saas_subscription_id')->nullable()->change();
        });
    }

    public function down(): void
    {
        Schema::table('saas_invoices', function (Blueprint $table) {
            $table->dropColumn(['purpose', 'description']);
        });
    }
};
