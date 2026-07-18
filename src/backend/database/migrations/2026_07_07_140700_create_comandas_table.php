<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        Schema::create('comandas', function (Blueprint $table) {
            $table->string('id')->primary();
            $table->string('barbearia_id')->index();
            $table->string('numero');
            $table->string('cliente_id')->nullable();
            $table->string('cliente_nome');
            $table->string('barbeiro_id')->nullable();
            $table->string('barbeiro_nome');
            $table->enum('status', ['aberta', 'fechada'])->default('aberta');
            $table->boolean('assinante')->default(false);
            $table->timestamps();
        });

        Schema::create('comanda_itens', function (Blueprint $table) {
            $table->string('id')->primary();
            $table->string('comanda_id')->index();
            $table->string('nome');
            $table->enum('tipo', ['servico', 'produto'])->default('servico');
            $table->decimal('valor', 8, 2)->default(0);
            $table->boolean('coberto')->default(false);
            $table->string('observacao')->nullable();
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('comanda_itens');
        Schema::dropIfExists('comandas');
    }
};
