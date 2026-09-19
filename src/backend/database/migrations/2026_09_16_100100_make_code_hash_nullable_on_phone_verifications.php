<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

/**
 * O provider Firebase não gera um código NOSSO (o OTP é do próprio Firebase).
 * Nesse fluxo apenas emitimos o token de uso único após validar o ID token —
 * sem code_hash. Torna code_hash opcional para que ambos os providers usem a
 * mesma tabela phone_verifications, sem duplicar infraestrutura.
 */
return new class extends Migration
{
    public function up(): void
    {
        Schema::table('phone_verifications', function (Blueprint $table) {
            $table->string('code_hash')->nullable()->change();
        });
    }

    public function down(): void
    {
        Schema::table('phone_verifications', function (Blueprint $table) {
            $table->string('code_hash')->nullable(false)->change();
        });
    }
};
