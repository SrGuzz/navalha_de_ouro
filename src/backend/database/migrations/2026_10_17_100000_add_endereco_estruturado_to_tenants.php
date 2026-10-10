<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

/**
 * Endereço da barbearia em partes (CEP, rua, número, complemento, bairro,
 * cidade e UF). `tenants.endereco` continua sendo a linha completa que o site
 * mostra e o mapa localiza — agora montada a partir das partes. Barbearias que
 * só têm o endereço em texto livre continuam funcionando até preencherem o CEP.
 */
return new class extends Migration
{
    public function up(): void
    {
        Schema::table('tenants', function (Blueprint $table) {
            $table->string('cep', 8)->nullable();
            $table->string('logradouro', 160)->nullable();
            $table->string('numero', 20)->nullable();
            $table->string('complemento', 80)->nullable();
            $table->string('bairro', 80)->nullable();
            $table->string('cidade', 80)->nullable();
            $table->string('uf', 2)->nullable();
        });
    }

    public function down(): void
    {
        Schema::table('tenants', function (Blueprint $table) {
            $table->dropColumn(['cep', 'logradouro', 'numero', 'complemento', 'bairro', 'cidade', 'uf']);
        });
    }
};
