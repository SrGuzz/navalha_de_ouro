<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

/**
 * Despesas da barbearia, para o lucro do mês (Relatórios › Faturamento › Lucro):
 * - despesas: cada conta lançada (aluguel de outubro, compra de produtos…), no
 *   dia em que vence ou foi paga, com a situação (paga ou a pagar);
 * - despesas_fixas: as que se repetem todo mês (aluguel, internet…), lançadas
 *   no mês com um clique. Uma fixa entra no máximo uma vez por mês
 *   (`despesa_fixa_id` + `competencia`).
 */
return new class extends Migration
{
    public function up(): void
    {
        Schema::create('despesas_fixas', function (Blueprint $table) {
            $table->string('id')->primary();
            $table->string('tenant_id');
            $table->string('descricao', 120);
            $table->string('categoria', 20);
            $table->decimal('valor', 10, 2);
            $table->unsignedTinyInteger('dia'); // 1 a 31; em mês mais curto, o último dia
            $table->string('forma', 20)->nullable();
            $table->boolean('ativa')->default(true);
            $table->timestamps();

            $table->foreign('tenant_id')->references('id')->on('tenants')->restrictOnDelete();
            $table->index(['tenant_id', 'ativa']);
        });

        Schema::create('despesas', function (Blueprint $table) {
            $table->string('id')->primary();
            $table->string('tenant_id');
            $table->date('data');
            $table->char('competencia', 7); // "2026-10", o mês da data
            $table->string('descricao', 120);
            $table->string('categoria', 20);
            $table->decimal('valor', 10, 2);
            $table->string('forma', 20)->nullable();
            $table->boolean('paga')->default(true);
            $table->string('observacao', 300)->nullable();
            $table->string('despesa_fixa_id')->nullable();
            $table->unsignedBigInteger('criado_por')->nullable();
            $table->timestamps();
            $table->softDeletes();

            $table->foreign('tenant_id')->references('id')->on('tenants')->restrictOnDelete();
            $table->foreign('despesa_fixa_id')->references('id')->on('despesas_fixas')->nullOnDelete();
            $table->index(['tenant_id', 'data']);
            $table->unique(['despesa_fixa_id', 'competencia']);
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('despesas');
        Schema::dropIfExists('despesas_fixas');
    }
};
