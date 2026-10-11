<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

/**
 * Galeria de temas do site: até 2 temas personalizados por barbearia (o Tema
 * padrão é fixo e não fica no banco). Salvar um tema não muda o site: a
 * aparência publicada continua em tenants.tema_site/cor_destaque, e
 * tenants.tema_site_id diz qual tema da galeria está no ar (null = padrão).
 */
return new class extends Migration
{
    public function up(): void
    {
        Schema::create('temas_site', function (Blueprint $table) {
            $table->string('id')->primary();
            $table->string('tenant_id');
            $table->string('nome', 40);
            $table->string('tema', 12)->default('escuro'); // escuro|claro|automatico
            $table->string('cor_destaque', 7)->nullable(); // #rrggbb; null = dourado padrão
            $table->timestamps();

            $table->foreign('tenant_id')->references('id')->on('tenants')->restrictOnDelete();
            $table->unique(['tenant_id', 'nome']);
        });

        Schema::table('tenants', function (Blueprint $table) {
            // Sem FK de propósito (temas_site já aponta para tenants): excluir o
            // tema ativo devolve o site ao padrão pela aplicação.
            $table->string('tema_site_id')->nullable();
        });
    }

    public function down(): void
    {
        Schema::table('tenants', function (Blueprint $table) {
            $table->dropColumn('tema_site_id');
        });
        Schema::dropIfExists('temas_site');
    }
};
