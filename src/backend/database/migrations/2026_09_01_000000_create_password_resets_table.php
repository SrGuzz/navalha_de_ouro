<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

/**
 * Tokens de "esqueci a senha" — para o cliente (guard "cliente") e para o painel
 * (guard "user"). Escopado ao tenant (e-mail é único por unidade, não global),
 * então o broker global padrão do Laravel não serve. O token é guardado só como
 * hash; o texto puro viaja apenas no link enviado por e-mail. Uso único
 * (consumed_at) e expiração curta (expires_at).
 */
return new class extends Migration
{
    public function up(): void
    {
        Schema::create('password_resets', function (Blueprint $table) {
            $table->string('id')->primary();
            $table->string('tenant_id')->index();
            $table->string('guard'); // 'cliente' | 'user'
            $table->string('email');
            $table->string('token_hash');
            $table->timestamp('expires_at');
            $table->timestamp('consumed_at')->nullable();
            $table->timestamps();

            $table->index(['tenant_id', 'guard', 'email']);
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('password_resets');
    }
};
