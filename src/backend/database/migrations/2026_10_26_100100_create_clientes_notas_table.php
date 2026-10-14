<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;
use Illuminate\Support\Str;

/**
 * Notas internas do cliente: várias por cliente, cada uma com quem escreveu e
 * se os outros usuários da barbearia podem ver (`privada` = só o autor vê).
 * A nota única que havia em clientes.observacoes vira a primeira nota de cada
 * cliente, visível para a equipe (como já era). A coluna antiga fica, sem uso,
 * para a versão anterior continuar funcionando durante o deploy.
 */
return new class extends Migration
{
    public function up(): void
    {
        Schema::create('clientes_notas', function (Blueprint $table) {
            $table->string('id')->primary();
            $table->string('tenant_id');
            $table->string('cliente_id');
            $table->unsignedBigInteger('user_id')->nullable();
            $table->string('autor_nome', 120);
            $table->text('texto');
            $table->boolean('privada')->default(false);
            $table->timestamps();

            $table->foreign('tenant_id')->references('id')->on('tenants')->restrictOnDelete();
            $table->foreign('cliente_id')->references('id')->on('clientes')->cascadeOnDelete();
            $table->foreign('user_id')->references('id')->on('users')->nullOnDelete();
            $table->index(['tenant_id', 'cliente_id', 'created_at']);
        });

        DB::table('clientes')->whereNotNull('observacoes')->where('observacoes', '!=', '')->orderBy('id')
            ->chunk(500, function ($clientes) {
                DB::table('clientes_notas')->insert($clientes->map(fn ($c) => [
                    'id' => (string) Str::ulid(),
                    'tenant_id' => $c->tenant_id,
                    'cliente_id' => $c->id,
                    'user_id' => null,
                    'autor_nome' => mb_substr((string) ($c->observacoes_atualizadas_por ?: 'Equipe'), 0, 120),
                    'texto' => $c->observacoes,
                    'privada' => false,
                    'created_at' => $c->observacoes_atualizadas_em ?? now(),
                    'updated_at' => $c->observacoes_atualizadas_em ?? now(),
                ])->all());
            });
    }

    public function down(): void
    {
        Schema::dropIfExists('clientes_notas');
    }
};
