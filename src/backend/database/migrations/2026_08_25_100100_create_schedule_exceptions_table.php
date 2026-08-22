<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

/**
 * Exceções pontuais de agenda (folga, férias, feriado, bloqueio, ausência) sem
 * alterar a escala semanal. `barbeiro_id` null = vale para a barbearia inteira.
 * Dia inteiro ou faixa de horário. Isolado por tenant.
 */
return new class extends Migration
{
    public function up(): void
    {
        Schema::create('schedule_exceptions', function (Blueprint $table) {
            $table->string('id')->primary();
            $table->string('tenant_id')->index();
            $table->string('barbeiro_id')->nullable()->index();
            $table->date('data');
            $table->boolean('dia_inteiro')->default(true);
            $table->unsignedInteger('inicio_min')->nullable();
            $table->unsignedInteger('fim_min')->nullable();
            $table->string('tipo')->default('bloqueio'); // folga|ferias|feriado|bloqueio|ausencia
            $table->string('motivo')->nullable();
            $table->timestamps();

            $table->index(['tenant_id', 'data']);
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('schedule_exceptions');
    }
};
