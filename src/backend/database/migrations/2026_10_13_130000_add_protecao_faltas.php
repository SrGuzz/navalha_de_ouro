<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

/**
 * Proteção contra faltas: quem precisa pagar sinal online para agendar, bloqueio
 * automático após N faltas e o que acontece no cancelamento em cima da hora.
 * Defaults preservam o comportamento anterior (sem sinal obrigatório, sem
 * bloqueio, cancelamento tardio recusado).
 */
return new class extends Migration
{
    public function up(): void
    {
        Schema::table('tenants', function (Blueprint $table) {
            $table->string('sinal_obrigatorio', 10)->default('nao'); // nao|todos|faltosos
            $table->unsignedSmallInteger('faltas_para_sinal')->default(1);
            $table->unsignedSmallInteger('faltas_para_bloqueio')->nullable(); // null = nunca bloqueia sozinho
            $table->string('cancelamento_tardio', 12)->default('bloquear'); // bloquear|reter_sinal
        });

        Schema::table('clientes', function (Blueprint $table) {
            $table->timestamp('bloqueado_em')->nullable();
            $table->string('bloqueio_motivo', 200)->nullable();
        });
    }

    public function down(): void
    {
        Schema::table('clientes', function (Blueprint $table) {
            $table->dropColumn(['bloqueado_em', 'bloqueio_motivo']);
        });
        Schema::table('tenants', function (Blueprint $table) {
            $table->dropColumn(['sinal_obrigatorio', 'faltas_para_sinal', 'faltas_para_bloqueio', 'cancelamento_tardio']);
        });
    }
};
