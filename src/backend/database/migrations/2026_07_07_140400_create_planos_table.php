<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        Schema::create('planos', function (Blueprint $table) {
            $table->string('id')->primary();
            $table->string('barbearia_id')->index();
            $table->string('nome');
            $table->decimal('preco_mensal', 8, 2);
            $table->enum('ciclo', ['mensal', 'trimestral', 'anual'])->default('mensal');
            $table->string('beneficios_extras')->nullable();
            $table->timestamps();
        });

        Schema::create('plano_servico', function (Blueprint $table) {
            $table->id();
            $table->string('plano_id')->index();
            $table->string('servico_id')->nullable();
            $table->string('servico_nome');
            // null = ilimitado
            $table->unsignedInteger('quantidade')->nullable();
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('plano_servico');
        Schema::dropIfExists('planos');
    }
};
