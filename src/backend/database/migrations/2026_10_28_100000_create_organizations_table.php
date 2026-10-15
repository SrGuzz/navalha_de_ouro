<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

/**
 * Rede de barbearias: agrupa unidades (tenants) sem mudar a operação de cada
 * uma. A barbearia continua sendo a unidade de isolamento; a organização só
 * diz quem é da mesma rede e qual é a matriz. Barbearia independente fica com
 * organization_id nulo. Sem exclusão física (restrict).
 *
 * Aditiva: tabela nova + coluna nullable em tenants. A versão anterior do app
 * ignora as duas, então web/worker antigos convivem com o banco já migrado.
 */
return new class extends Migration
{
    public function up(): void
    {
        Schema::create('organizations', function (Blueprint $table) {
            $table->string('id')->primary();
            $table->string('nome', 120);
            // Endereço público da rede (<slug>.<domínio>): mesmo espaço de nomes
            // dos subdomínios das barbearias.
            $table->string('slug', 63)->nullable()->unique();
            $table->string('status', 20)->default('active');
            // Matriz: uma unidade só é matriz de uma rede.
            $table->string('primary_tenant_id')->nullable()->unique();
            $table->timestamps();
        });

        Schema::table('tenants', function (Blueprint $table) {
            $table->string('organization_id')->nullable()->index();
            $table->foreign('organization_id')->references('id')->on('organizations')->restrictOnDelete();
            // Alvo da FK composta da matriz (id já é único; o par permite a FK).
            $table->unique(['id', 'organization_id']);
        });

        // A matriz precisa ser unidade DA PRÓPRIA rede: o par (matriz, rede)
        // existe em tenants. Também impede tirar a matriz da rede sem trocá-la.
        Schema::table('organizations', function (Blueprint $table) {
            $table->foreign(['primary_tenant_id', 'id'])
                ->references(['id', 'organization_id'])->on('tenants')->restrictOnDelete();
        });
    }

    public function down(): void
    {
        Schema::table('organizations', function (Blueprint $table) {
            $table->dropForeign(['primary_tenant_id', 'id']);
        });
        Schema::table('tenants', function (Blueprint $table) {
            $table->dropUnique(['id', 'organization_id']);
            $table->dropForeign(['organization_id']);
            $table->dropIndex(['organization_id']);
            $table->dropColumn('organization_id');
        });
        Schema::dropIfExists('organizations');
    }
};
