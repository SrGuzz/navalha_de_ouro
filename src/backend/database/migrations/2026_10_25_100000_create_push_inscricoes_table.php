<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

/**
 * Aparelhos que aceitaram notificações do app (Web Push). Cada linha é um
 * navegador de uma pessoa: da equipe (`users`) ou cliente (`clientes`). O
 * endereço de entrega é único: se outra pessoa entrar no mesmo aparelho, a
 * inscrição passa para ela.
 */
return new class extends Migration
{
    public function up(): void
    {
        Schema::create('push_inscricoes', function (Blueprint $table) {
            $table->string('id')->primary();
            $table->string('tenant_id');
            $table->string('dono_tipo', 10); // 'user' | 'cliente'
            $table->string('dono_id');
            $table->text('endpoint');
            $table->char('endpoint_hash', 64); // sha256 do endpoint, para o unique
            $table->text('chave_p256dh');
            $table->text('chave_auth');
            $table->string('aparelho', 120)->nullable();
            $table->timestamp('ultimo_envio_em')->nullable();
            $table->timestamps();

            $table->foreign('tenant_id')->references('id')->on('tenants')->cascadeOnDelete();
            $table->unique('endpoint_hash');
            $table->index(['tenant_id', 'dono_tipo', 'dono_id']);
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('push_inscricoes');
    }
};
