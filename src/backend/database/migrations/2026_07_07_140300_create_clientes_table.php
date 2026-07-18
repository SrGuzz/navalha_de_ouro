<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        Schema::create('clientes', function (Blueprint $table) {
            $table->string('id')->primary();
            $table->string('barbearia_id')->index();
            $table->string('nome');
            $table->string('telefone');
            $table->string('email')->nullable();
            $table->date('cliente_desde');
            $table->unsignedInteger('visitas')->default(0);
            $table->unsignedInteger('faltas')->default(0);
            $table->text('observacoes')->nullable();
            $table->json('preferencias')->nullable();
            $table->string('plano_id')->nullable()->index();
            $table->unsignedInteger('fidelidade_selos')->default(0);
            $table->decimal('creditos', 8, 2)->default(0);
            $table->timestamps();

            $table->unique(['barbearia_id', 'telefone']);
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('clientes');
    }
};
