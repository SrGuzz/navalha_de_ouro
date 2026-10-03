<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

/**
 * Plano "sob consulta": o valor é combinado com cada empresa. O `preco` continua
 * sendo o valor de cobrança de quem a equipe colocar no plano, mas não aparece
 * no site nem no cadastro público, e o autocadastro nesse plano é recusado.
 */
return new class extends Migration
{
    public function up(): void
    {
        Schema::table('saas_plans', function (Blueprint $table) {
            $table->boolean('price_on_request')->default(false)->after('preco');
        });
    }

    public function down(): void
    {
        Schema::table('saas_plans', function (Blueprint $table) {
            $table->dropColumn('price_on_request');
        });
    }
};
