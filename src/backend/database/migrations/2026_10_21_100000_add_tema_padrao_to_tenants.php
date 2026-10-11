<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;

/**
 * Modo do Tema padrão (escuro, claro ou automático): o dono escolhe como nos
 * outros temas; o nome e a cor (o dourado) não mudam. Quem já estava com o
 * site no claro ou no automático sem cor e sem tema personalizado (o antigo
 * "Tema padrão claro") continua com o site igual.
 */
return new class extends Migration
{
    public function up(): void
    {
        Schema::table('tenants', function (Blueprint $table) {
            $table->string('tema_padrao', 20)->default('escuro');
        });

        DB::table('tenants')
            ->whereNull('tema_site_id')
            ->whereNull('cor_destaque')
            ->whereIn('tema_site', ['claro', 'automatico'])
            ->update(['tema_padrao' => DB::raw('tema_site')]);
    }

    public function down(): void
    {
        Schema::table('tenants', function (Blueprint $table) {
            $table->dropColumn('tema_padrao');
        });
    }
};
