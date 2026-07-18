<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        Schema::create('agendamentos', function (Blueprint $table) {
            $table->string('id')->primary();
            $table->string('barbearia_id')->index();
            $table->string('cliente_id')->nullable()->index();
            $table->string('cliente_nome')->nullable();
            $table->string('servico_id')->nullable();
            $table->string('servico_nome');
            $table->string('barbeiro_id')->index();
            $table->date('data');
            $table->unsignedInteger('inicio_min');
            $table->unsignedInteger('duracao_min');
            $table->enum('status', ['agendado', 'confirmado', 'andamento', 'concluido', 'noshow', 'bloqueio'])
                ->default('agendado');
            $table->boolean('pago')->default(false);
            $table->boolean('assinante')->default(false);
            $table->text('observacoes')->nullable();
            $table->string('forma_pagamento')->nullable();
            $table->timestamps();

            $table->index(['barbeiro_id', 'data']);
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('agendamentos');
    }
};
