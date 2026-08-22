<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

/**
 * Auditoria das operações ADMINISTRATIVAS da plataforma (painel): suspender/
 * reativar tenant, criar/desabilitar platform admin, etc. Guarda o ator, a ação
 * e o alvo — NUNCA segredos. (Eventos de billing continuam em
 * saas_billing_audit_logs.)
 */
return new class extends Migration
{
    public function up(): void
    {
        Schema::create('platform_audit_logs', function (Blueprint $table) {
            $table->string('id')->primary();
            $table->string('actor_user_id')->nullable()->index();
            $table->string('action');
            $table->string('target_type')->nullable();
            $table->string('target_id')->nullable();
            $table->json('metadata')->nullable();
            $table->timestamp('created_at')->nullable();

            $table->index(['target_type', 'target_id']);
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('platform_audit_logs');
    }
};
