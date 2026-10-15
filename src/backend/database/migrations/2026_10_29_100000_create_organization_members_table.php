<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

/**
 * Quem da rede vê o relatório consolidado. A AW Code concede o acesso a um
 * dono da matriz (o tenant é sempre a matriz na v1); revogar só preenche
 * disabled_at, para o histórico ficar. Não dá login em outra unidade nem
 * substitui o User operacional: o acesso é conferido de novo a cada pedido
 * (rede ativa, mesma matriz, dono ativo).
 *
 * Aditiva: tabela nova, sem tocar nas existentes. Sem exclusão física
 * (restrict nas três FKs).
 */
return new class extends Migration
{
    public function up(): void
    {
        Schema::create('organization_members', function (Blueprint $table) {
            $table->string('id')->primary();
            $table->string('organization_id');
            $table->string('tenant_id');
            $table->unsignedBigInteger('user_id');
            $table->string('papel', 30)->default('consolidado');
            $table->timestamp('concedido_em')->nullable();
            $table->timestamp('disabled_at')->nullable();
            $table->timestamps();

            $table->unique(['organization_id', 'user_id']);
            $table->index('tenant_id');
            $table->index('user_id');
            $table->foreign('organization_id')->references('id')->on('organizations')->restrictOnDelete();
            $table->foreign('tenant_id')->references('id')->on('tenants')->restrictOnDelete();
            $table->foreign('user_id')->references('id')->on('users')->restrictOnDelete();
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('organization_members');
    }
};
