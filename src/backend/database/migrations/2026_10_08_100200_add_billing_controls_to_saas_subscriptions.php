<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;

/**
 * - billing_anchor_day: dia do aniversário da cobrança (do 1º vencimento), para
 *   meses curtos não deslocarem a data de referência para sempre.
 * - suspension_reason: separa a suspensão FINANCEIRA (lifecycle) da
 *   ADMINISTRATIVA (plataforma) — pagamento só remove a financeira.
 * - remote_setup_error: por que a recorrência remota ainda não existe
 *   (ex.: faltam dados de cobrança), para o painel orientar o dono.
 */
return new class extends Migration
{
    public function up(): void
    {
        Schema::table('saas_subscriptions', function (Blueprint $table) {
            $table->unsignedTinyInteger('billing_anchor_day')->nullable();
            $table->string('suspension_reason', 20)->nullable();
            $table->string('remote_setup_error', 120)->nullable();
        });

        // Suspensões já existentes: a origem é registrada na auditoria do billing
        // (lifecycle grava origem=grace_expirado). Sem esse registro, trata como
        // administrativa — o mais conservador (pagamento não a remove sozinho).
        $financeiras = DB::table('saas_billing_audit_logs')
            ->where('event', 'subscription_suspended')
            ->where('meta', 'like', '%grace_expirado%')
            ->pluck('saas_subscription_id')
            ->filter()
            ->unique()
            ->all();

        DB::table('saas_subscriptions')->where('status', 'suspended')->whereIn('id', $financeiras)->update(['suspension_reason' => 'financial']);
        DB::table('saas_subscriptions')->where('status', 'suspended')->whereNull('suspension_reason')->update(['suspension_reason' => 'administrative']);
    }

    public function down(): void
    {
        Schema::table('saas_subscriptions', function (Blueprint $table) {
            $table->dropColumn(['billing_anchor_day', 'suspension_reason', 'remote_setup_error']);
        });
    }
};
