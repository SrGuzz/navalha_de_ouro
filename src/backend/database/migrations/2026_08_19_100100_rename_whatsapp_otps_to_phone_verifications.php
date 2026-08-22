<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

/**
 * Unifica a infraestrutura de OTP: renomeia whatsapp_otps → phone_verifications
 * e acrescenta o token de verificação (referência de uso único, cifrada) e a
 * marca de consumo. Passa a atender tanto o fluxo autenticado quanto o
 * pré-cadastro (sem Customer ainda), sem duplicar a geração/validação.
 */
return new class extends Migration
{
    public function up(): void
    {
        Schema::rename('whatsapp_otps', 'phone_verifications');

        Schema::table('phone_verifications', function (Blueprint $table) {
            // Token entregue ao cliente após verificar o código; consumido no
            // cadastro. Guardado como HASH (nunca em texto puro).
            $table->string('token_hash')->nullable()->after('verified_at');
            $table->timestamp('consumed_at')->nullable()->after('token_hash');
        });
    }

    public function down(): void
    {
        Schema::table('phone_verifications', function (Blueprint $table) {
            $table->dropColumn(['token_hash', 'consumed_at']);
        });

        Schema::rename('phone_verifications', 'whatsapp_otps');
    }
};
