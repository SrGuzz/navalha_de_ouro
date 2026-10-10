<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

/**
 * Rebaixamento de plano agendado para o fim do período já pago: o plano atual
 * vale até `pending_plan_effective_at`; depois, o `pending_saas_plan_id`. Colunas
 * novas e nulas — nenhuma assinatura existente muda.
 */
return new class extends Migration
{
    public function up(): void
    {
        Schema::table('saas_subscriptions', function (Blueprint $table) {
            $table->string('pending_saas_plan_id')->nullable()->after('saas_plan_id')->index();
            $table->timestamp('pending_plan_effective_at')->nullable()->after('pending_saas_plan_id');
        });
    }

    public function down(): void
    {
        Schema::table('saas_subscriptions', function (Blueprint $table) {
            $table->dropIndex(['pending_saas_plan_id']);
            $table->dropColumn(['pending_saas_plan_id', 'pending_plan_effective_at']);
        });
    }
};
