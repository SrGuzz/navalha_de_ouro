<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        Schema::create('produtos', function (Blueprint $table) {
            $table->string('id')->primary();
            $table->string('barbearia_id')->index();
            $table->string('nome');
            $table->enum('categoria', ['revenda', 'insumo'])->default('revenda');
            $table->integer('quantidade')->default(0);
            $table->integer('minimo')->default(0);
            $table->decimal('custo', 8, 2)->default(0);
            $table->decimal('venda', 8, 2)->nullable();
            $table->timestamps();
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('produtos');
    }
};
