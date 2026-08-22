<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

/**
 * Completa o plano SaaS com slug, periodicidade e trial. `preco` (decimal),
 * `nome`, `ativo` e os limites/flags já existiam.
 */
return new class extends Migration
{
    public function up(): void
    {
        Schema::table('saas_plans', function (Blueprint $table) {
            $table->string('slug')->nullable()->unique()->after('nome');
            $table->string('billing_interval')->default('monthly')->after('preco'); // monthly | yearly
            $table->unsignedInteger('trial_days')->default(0)->after('billing_interval');
        });
    }

    public function down(): void
    {
        Schema::table('saas_plans', function (Blueprint $table) {
            $table->dropColumn(['slug', 'billing_interval', 'trial_days']);
        });
    }
};
