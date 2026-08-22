<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

/**
 * Trilha de auditoria do billing SaaS: trial_started, subscription_created,
 * invoice_paid, plan_changed, suspended, etc. Registra tenant/subscription/actor
 * e metadados — NUNCA credenciais.
 */
return new class extends Migration
{
    public function up(): void
    {
        Schema::create('saas_billing_audit_logs', function (Blueprint $table) {
            $table->string('id')->primary();
            $table->string('tenant_id')->index();
            $table->string('saas_subscription_id')->nullable()->index();
            $table->string('event');
            $table->string('actor_type')->nullable(); // system | platform_admin | tenant
            $table->string('actor_id')->nullable();
            $table->json('meta')->nullable();
            $table->timestamp('created_at')->nullable();
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('saas_billing_audit_logs');
    }
};
