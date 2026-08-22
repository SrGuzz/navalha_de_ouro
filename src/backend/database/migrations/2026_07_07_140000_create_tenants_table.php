<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

/**
 * Tenant = cliente/organização do SaaS (a barbearia). É a chave de isolamento
 * multi-tenant (tenant_id em todas as tabelas de domínio). Os campos de perfil
 * (nome, cnpj, whatsapp, endereco, horarios) representam, por ora, a única
 * unidade do tenant; quando houver filiais, migram para uma tabela `unidades`.
 */
return new class extends Migration
{
    public function up(): void
    {
        Schema::create('tenants', function (Blueprint $table) {
            $table->string('id')->primary();
            $table->string('nome');
            $table->string('slug')->nullable()->unique();
            $table->string('subdomain')->nullable()->unique();
            $table->string('status')->default('active');
            $table->string('database_strategy')->default('shared');
            $table->string('whatsapp_mode')->default('platform');
            $table->string('timezone')->default('America/Sao_Paulo');
            $table->string('saas_plan_id')->nullable()->index();

            // Perfil da barbearia (consumido pelo SPA em /api/barbearia).
            $table->string('cnpj')->nullable();
            $table->string('whatsapp')->nullable();
            $table->string('endereco')->nullable();

            $table->timestamps();
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('tenants');
    }
};
