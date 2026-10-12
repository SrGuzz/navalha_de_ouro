<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;

/**
 * Serviço já pago pelo site: o item da comanda guarda o pagamento online
 * (`payments`) que o quitou. A comanda não cobra de novo esse item, e o
 * faturamento conta o dinheiro uma vez só, pelo pagamento online.
 *
 * Comandas antigas ficam sem a marca: nelas a equipe registrou o valor na
 * própria comanda, e o faturamento continua contando por ela.
 */
return new class extends Migration
{
    public function up(): void
    {
        Schema::table('comanda_itens', function (Blueprint $table) {
            $table->string('payment_id')->nullable();
            $table->index('payment_id');
        });

        // O SQLite (testes) não acrescenta chave estrangeira numa tabela existente.
        if (DB::getDriverName() !== 'sqlite') {
            Schema::table('comanda_itens', function (Blueprint $table) {
                $table->foreign('payment_id')->references('id')->on('payments')->nullOnDelete();
            });
        }
    }

    public function down(): void
    {
        if (DB::getDriverName() !== 'sqlite') {
            Schema::table('comanda_itens', function (Blueprint $table) {
                $table->dropForeign(['payment_id']);
            });
        }
        Schema::table('comanda_itens', function (Blueprint $table) {
            $table->dropIndex(['payment_id']);
            $table->dropColumn('payment_id');
        });
    }
};
