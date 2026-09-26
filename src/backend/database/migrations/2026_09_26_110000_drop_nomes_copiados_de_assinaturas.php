<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;

/**
 * Remove as cópias cliente_nome/plano_nome de assinaturas: cliente_id e
 * plano_id são obrigatórios (e agora têm FK), então o nome vem sempre do
 * cadastro — sem risco de divergir quando o cliente ou o plano é renomeado.
 * (Em agendamentos/comandas a cópia continua: lá o id é opcional e o nome é
 * histórico do atendimento.)
 */
return new class extends Migration
{
    public function up(): void
    {
        Schema::table('assinaturas', function (Blueprint $table) {
            $table->dropColumn(['cliente_nome', 'plano_nome']);
        });
    }

    public function down(): void
    {
        Schema::table('assinaturas', function (Blueprint $table) {
            $table->string('cliente_nome')->nullable();
            $table->string('plano_nome')->nullable();
        });

        DB::table('assinaturas')->update([
            'cliente_nome' => DB::raw('(select nome from clientes where clientes.id = assinaturas.cliente_id)'),
            'plano_nome' => DB::raw('(select nome from planos where planos.id = assinaturas.plano_id)'),
        ]);
    }
};
