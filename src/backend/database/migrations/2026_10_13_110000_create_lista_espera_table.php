<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

/**
 * Lista de espera: o cliente pede um dia (e, opcionalmente, serviço,
 * profissional e período) sem horário livre; quando um horário daquele dia é
 * liberado, ele é avisado. Não reserva nada: o primeiro que agendar leva.
 */
return new class extends Migration
{
    public function up(): void
    {
        Schema::create('lista_espera', function (Blueprint $table) {
            $table->string('id')->primary();
            $table->string('tenant_id');
            $table->string('cliente_id');
            $table->string('servico_id')->nullable();
            $table->string('barbeiro_id')->nullable(); // null = qualquer profissional
            $table->date('data');
            $table->string('periodo', 10)->default('qualquer'); // qualquer|manha|tarde|noite
            $table->string('observacao', 300)->nullable();
            $table->string('status', 12)->default('aguardando'); // aguardando|avisado|atendido|cancelado
            $table->timestamp('avisado_em')->nullable();
            $table->timestamps();

            $table->foreign('tenant_id')->references('id')->on('tenants')->restrictOnDelete();
            $table->foreign('cliente_id')->references('id')->on('clientes')->cascadeOnDelete();
            $table->foreign('servico_id')->references('id')->on('servicos')->nullOnDelete();
            $table->foreign('barbeiro_id')->references('id')->on('barbeiros')->nullOnDelete();

            $table->index(['tenant_id', 'data', 'status']);
            $table->index(['tenant_id', 'cliente_id', 'status']);
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('lista_espera');
    }
};
