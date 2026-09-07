<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

/**
 * PDV — Fase 2: pagamentos de uma comanda (permite dividir em várias formas).
 * `caixa_id` fica para a Fase 3 (vínculo com a sessão de caixa).
 */
return new class extends Migration
{
    public function up(): void
    {
        Schema::create('comanda_pagamentos', function (Blueprint $table) {
            $table->string('id')->primary();
            $table->string('tenant_id')->index();
            $table->string('comanda_id')->index();
            $table->string('forma'); // pix | dinheiro | cartao | credito
            $table->decimal('valor', 10, 2);
            $table->timestamps();
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('comanda_pagamentos');
    }
};
