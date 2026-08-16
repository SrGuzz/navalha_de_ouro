<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Hash;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        Schema::table('clientes', function (Blueprint $table) {
            // Senha de acesso do cliente à sua conta. Nullable para não quebrar
            // linhas antigas; o backfill abaixo garante que os clientes já
            // cadastrados consigam entrar.
            $table->string('password')->nullable()->after('email');
        });

        // Clientes que já existiam ganham uma senha padrão para o demo — assim o
        // login funciona imediatamente (ex.: Thiago Prado). Em produção, o ideal
        // é forçar troca no primeiro acesso.
        DB::table('clientes')->whereNull('password')->update([
            'password' => Hash::make('senha1234'),
        ]);
    }

    public function down(): void
    {
        Schema::table('clientes', function (Blueprint $table) {
            $table->dropColumn('password');
        });
    }
};
