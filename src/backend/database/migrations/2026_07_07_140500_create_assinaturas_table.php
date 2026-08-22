<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        Schema::create('assinaturas', function (Blueprint $table) {
            $table->string('id')->primary();
            $table->string('tenant_id')->index();
            $table->string('cliente_id')->index();
            $table->string('cliente_nome');
            $table->string('plano_id')->index();
            $table->string('plano_nome');
            $table->enum('status', ['ativo', 'inadimplente', 'cancelado'])->default('ativo');
            $table->string('uso_ciclo_label')->default('—');
            $table->string('proxima_cobranca')->default('—');
            $table->timestamps();
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('assinaturas');
    }
};
