<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

/**
 * Fotos de cliente e de profissional. Ficam no banco (em base64), porque o
 * disco do container é apagado a cada deploy e não há storage externo. O
 * navegador já manda a foto reduzida (quadrada, ~320 px, poucos KB).
 * Uma foto por pessoa: trocar apaga a anterior e cria outra (outro id = outra
 * URL, o que renova o cache do navegador).
 *
 * `foto_google_url`: a foto da conta Google, guardada no login com o Google e
 * usada quando a pessoa não enviou uma foto própria.
 */
return new class extends Migration
{
    public function up(): void
    {
        Schema::create('fotos', function (Blueprint $table) {
            $table->string('id')->primary();
            $table->string('tenant_id');
            $table->string('dono_tipo', 10); // 'cliente' | 'barbeiro'
            $table->string('dono_id');
            $table->string('mime', 20);
            $table->unsignedInteger('bytes');
            $table->longText('dados');
            $table->timestamps();

            $table->foreign('tenant_id')->references('id')->on('tenants')->cascadeOnDelete();
            $table->unique(['tenant_id', 'dono_tipo', 'dono_id']);
        });

        Schema::table('clientes', function (Blueprint $table) {
            $table->string('foto_google_url', 500)->nullable();
        });
        Schema::table('users', function (Blueprint $table) {
            $table->string('foto_google_url', 500)->nullable();
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('fotos');
        Schema::table('clientes', fn (Blueprint $table) => $table->dropColumn('foto_google_url'));
        Schema::table('users', fn (Blueprint $table) => $table->dropColumn('foto_google_url'));
    }
};
