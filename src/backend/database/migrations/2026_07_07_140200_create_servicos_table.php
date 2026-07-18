<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        Schema::create('servicos', function (Blueprint $table) {
            $table->string('id')->primary();
            $table->string('barbearia_id')->index();
            $table->string('nome');
            $table->unsignedInteger('duracao_min');
            $table->decimal('preco', 8, 2);
            $table->unsignedInteger('comissao_pct');
            $table->enum('tipo', ['servico', 'combo'])->default('servico');
            $table->boolean('ativo')->default(true);
            $table->boolean('cobre_por_assinatura')->default(false);
            $table->timestamps();
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('servicos');
    }
};
