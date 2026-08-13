<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

/**
 * Expediente vira dado estruturado.
 *
 * Antes, o horário de funcionamento existia só como estado local da tela de
 * Configurações e a escala do barbeiro como texto livre ("Ter–Sáb, 9h–19h").
 * Nada disso era consultável, então a API aceitava agendamento em dia fechado
 * ou em dia que o barbeiro não trabalha.
 */
return new class extends Migration
{
    public function up(): void
    {
        Schema::table('barbearias', function (Blueprint $table) {
            // Lista de 7 posições; o índice é o dia da semana (0 = domingo),
            // igual ao Carbon::dayOfWeek e ao Date#getDay() do JS.
            $table->json('horarios')->nullable();
        });

        Schema::table('barbeiros', function (Blueprint $table) {
            $table->json('dias_trabalho')->nullable();
            $table->unsignedSmallInteger('inicio_min')->default(540);
            $table->unsignedSmallInteger('fim_min')->default(1140);
        });
    }

    public function down(): void
    {
        Schema::table('barbearias', function (Blueprint $table) {
            $table->dropColumn('horarios');
        });

        Schema::table('barbeiros', function (Blueprint $table) {
            $table->dropColumn(['dias_trabalho', 'inicio_min', 'fim_min']);
        });
    }
};
