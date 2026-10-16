<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;

/**
 * Fase 7 — plano do cliente em várias unidades da rede. Aditiva: duas tabelas
 * novas e duas colunas nullable em agendamentos, sem backfill.
 *
 * - agendamentos.assinatura_id: assinatura que deu o benefício (gravada nos
 *   usos novos, na origem e na filial). Usos antigos ficam null e continuam
 *   contando só para o cliente da própria barbearia (fallback conservador).
 * - agendamentos.servico_origem_id: snapshot do serviço da ORIGEM que o uso
 *   consumiu na filial. Mudar ou retirar o mapeamento depois não tira o uso
 *   do saldo. Sem FK de propósito (é um retrato do momento da reserva).
 * - plano_servico_unidades: o dono da origem liga um serviço do plano a um
 *   serviço local de outra unidade da rede (nunca por nome).
 * - assinatura_vinculos: código de uso único (só o hash) e o vínculo da ficha
 *   local da filial com a assinatura da origem. Revogar só preenche
 *   revogado_em; nada é apagado.
 */
return new class extends Migration
{
    public function up(): void
    {
        Schema::table('agendamentos', function (Blueprint $table) {
            $table->string('assinatura_id')->nullable();
            $table->string('servico_origem_id')->nullable();

            $table->index(['assinatura_id', 'data']);
            $table->foreign('assinatura_id')->references('id')->on('assinaturas')->restrictOnDelete();
        });

        Schema::create('plano_servico_unidades', function (Blueprint $table) {
            $table->string('id')->primary();
            $table->string('tenant_id');
            $table->string('plano_id');
            $table->string('servico_origem_id');
            $table->string('unidade_tenant_id');
            $table->string('servico_local_id');
            $table->timestamps();

            $table->unique(['plano_id', 'unidade_tenant_id', 'servico_local_id'], 'plano_servico_unidades_local_unique');
            $table->index(['unidade_tenant_id', 'servico_local_id']);
            $table->index('tenant_id');
            $table->foreign('tenant_id')->references('id')->on('tenants')->restrictOnDelete();
            $table->foreign('plano_id')->references('id')->on('planos')->cascadeOnDelete();
            $table->foreign('servico_origem_id')->references('id')->on('servicos')->restrictOnDelete();
            $table->foreign('unidade_tenant_id')->references('id')->on('tenants')->restrictOnDelete();
            $table->foreign('servico_local_id')->references('id')->on('servicos')->restrictOnDelete();
        });

        Schema::create('assinatura_vinculos', function (Blueprint $table) {
            $table->string('id')->primary();
            $table->string('assinatura_id');
            $table->string('origem_tenant_id');
            $table->string('tenant_id');
            $table->string('cliente_id')->nullable();
            $table->string('codigo_hash', 64)->nullable()->unique();
            $table->timestamp('codigo_expira_em')->nullable();
            $table->timestamp('vinculado_em')->nullable();
            $table->timestamp('revogado_em')->nullable();
            $table->string('revogado_motivo', 40)->nullable();
            $table->timestamps();

            $table->index(['tenant_id', 'cliente_id']);
            $table->index(['assinatura_id', 'tenant_id']);
            $table->foreign('assinatura_id')->references('id')->on('assinaturas')->restrictOnDelete();
            $table->foreign('origem_tenant_id')->references('id')->on('tenants')->restrictOnDelete();
            $table->foreign('tenant_id')->references('id')->on('tenants')->restrictOnDelete();
            $table->foreign('cliente_id')->references('id')->on('clientes')->restrictOnDelete();
        });

        // Um vínculo ativo por ficha local e um por assinatura em cada unidade
        // (índices parciais: SQLite e PostgreSQL).
        DB::statement('CREATE UNIQUE INDEX assinatura_vinculos_cliente_ativo ON assinatura_vinculos (tenant_id, cliente_id) WHERE vinculado_em IS NOT NULL AND revogado_em IS NULL');
        DB::statement('CREATE UNIQUE INDEX assinatura_vinculos_assinatura_ativo ON assinatura_vinculos (assinatura_id, tenant_id) WHERE vinculado_em IS NOT NULL AND revogado_em IS NULL');
    }

    public function down(): void
    {
        Schema::dropIfExists('assinatura_vinculos');
        Schema::dropIfExists('plano_servico_unidades');
        Schema::table('agendamentos', function (Blueprint $table) {
            $table->dropForeign(['assinatura_id']);
            $table->dropIndex(['assinatura_id', 'data']);
            $table->dropColumn(['assinatura_id', 'servico_origem_id']);
        });
    }
};
