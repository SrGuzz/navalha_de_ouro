<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;

/**
 * Relatórios de clientes:
 * - agendamentos.cancelado_em / cancelado_de: quando o horário foi cancelado e
 *   de qual status. Separa o cancelamento em cima da hora (pelo prazo das
 *   regras) da expiração automática de um PIX não pago. Os já cancelados
 *   ganham o updated_at como melhor aproximação.
 * - clientes_contatos: quem a equipe já chamou de volta (WhatsApp, ligação…),
 *   para a lista "Chame de volta" não repetir e para medir quem voltou.
 */
return new class extends Migration
{
    public function up(): void
    {
        Schema::table('agendamentos', function (Blueprint $table) {
            $table->timestamp('cancelado_em')->nullable();
            $table->string('cancelado_de', 30)->nullable();
        });

        DB::table('agendamentos')->where('status', 'cancelado')->whereNull('cancelado_em')
            ->update(['cancelado_em' => DB::raw('updated_at')]);

        Schema::create('clientes_contatos', function (Blueprint $table) {
            $table->string('id')->primary();
            $table->string('tenant_id');
            $table->string('cliente_id');
            $table->unsignedBigInteger('user_id')->nullable();
            $table->string('canal', 20)->default('whatsapp'); // whatsapp|telefone|outro
            $table->timestamp('created_at')->nullable();

            $table->foreign('tenant_id')->references('id')->on('tenants')->restrictOnDelete();
            $table->foreign('cliente_id')->references('id')->on('clientes')->cascadeOnDelete();
            $table->index(['tenant_id', 'cliente_id', 'created_at']);
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('clientes_contatos');
        Schema::table('agendamentos', function (Blueprint $table) {
            $table->dropColumn(['cancelado_em', 'cancelado_de']);
        });
    }
};
