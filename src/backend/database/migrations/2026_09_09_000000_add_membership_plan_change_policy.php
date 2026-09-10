<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        Schema::table('tenants', function (Blueprint $table) {
            $table->string('membership_plan_change_policy', 32)
                ->default('preserve_existing')
                ->after('payment_expiration_minutes');
        });

        Schema::table('assinaturas', function (Blueprint $table) {
            $table->decimal('contracted_price', 10, 2)->nullable()->after('plano_nome');
            $table->string('billing_cycle', 20)->nullable()->after('contracted_price');
        });

        // Preserva as condições conhecidas das assinaturas anteriores à migração.
        DB::table('assinaturas')->orderBy('id')->chunk(100, function ($subscriptions) {
            foreach ($subscriptions as $subscription) {
                $plan = DB::table('planos')
                    ->where('id', $subscription->plano_id)
                    ->where('tenant_id', $subscription->tenant_id)
                    ->first(['preco_mensal', 'ciclo']);

                if ($plan) {
                    DB::table('assinaturas')->where('id', $subscription->id)->update([
                        'contracted_price' => $plan->preco_mensal,
                        'billing_cycle' => $plan->ciclo,
                    ]);
                }
            }
        });
    }

    public function down(): void
    {
        Schema::table('assinaturas', function (Blueprint $table) {
            $table->dropColumn(['contracted_price', 'billing_cycle']);
        });

        Schema::table('tenants', function (Blueprint $table) {
            $table->dropColumn('membership_plan_change_policy');
        });
    }
};
