<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        Schema::create('barbeiros', function (Blueprint $table) {
            $table->string('id')->primary();
            $table->string('barbearia_id')->index();
            $table->string('nome');
            $table->string('iniciais', 4);
            $table->string('cor', 9);
            $table->string('especialidades');
            $table->decimal('nota_media', 2, 1)->default(0);
            $table->unsignedInteger('avaliacoes')->default(0);
            $table->string('horario');
            $table->boolean('ativo')->default(true);
            $table->timestamps();
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('barbeiros');
    }
};
