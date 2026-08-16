<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

/**
 * O login com Google cria a conta do cliente a partir do e-mail — sem telefone.
 * Por isso o telefone passa a ser opcional. O índice único (barbearia_id,
 * telefone) segue válido: no Postgres vários NULLs são considerados distintos.
 */
return new class extends Migration
{
    public function up(): void
    {
        Schema::table('clientes', function (Blueprint $table) {
            $table->string('telefone')->nullable()->change();
        });
    }

    public function down(): void
    {
        Schema::table('clientes', function (Blueprint $table) {
            $table->string('telefone')->nullable(false)->change();
        });
    }
};
