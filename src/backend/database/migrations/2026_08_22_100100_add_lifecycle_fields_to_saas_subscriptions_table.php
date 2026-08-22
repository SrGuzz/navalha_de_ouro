<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;

/**
 * Ciclo de vida completo da assinatura: trial, tolerância (grace) e término. E um
 * índice ÚNICO PARCIAL garantindo, no banco, no máximo UMA assinatura "vigente"
 * por tenant (trialing/active/past_due/incomplete) — histórico antigo permanece.
 */
return new class extends Migration
{
    public function up(): void
    {
        Schema::table('saas_subscriptions', function (Blueprint $table) {
            $table->timestamp('trial_ends_at')->nullable()->after('starts_at');
            $table->timestamp('grace_period_ends_at')->nullable()->after('current_period_end');
            $table->timestamp('ended_at')->nullable()->after('cancelled_at');
        });

        // Partial unique index (SQLite 3.8+ e Postgres suportam a mesma sintaxe).
        DB::statement(
            "CREATE UNIQUE INDEX saas_subscriptions_uma_vigente
             ON saas_subscriptions (tenant_id)
             WHERE status IN ('trialing', 'active', 'past_due', 'incomplete')"
        );
    }

    public function down(): void
    {
        DB::statement('DROP INDEX IF EXISTS saas_subscriptions_uma_vigente');

        Schema::table('saas_subscriptions', function (Blueprint $table) {
            $table->dropColumn(['trial_ends_at', 'grace_period_ends_at', 'ended_at']);
        });
    }
};
