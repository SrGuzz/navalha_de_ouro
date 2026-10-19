<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        Schema::table('clientes', function (Blueprint $table) {
            // Sem inferir vínculos de e-mails ou fotos das contas legadas.
            $table->string('google_sub', 255)->nullable();
            $table->unique(['tenant_id', 'google_sub']);
        });
    }

    public function down(): void
    {
        Schema::table('clientes', function (Blueprint $table) {
            $table->dropUnique(['tenant_id', 'google_sub']);
            $table->dropColumn('google_sub');
        });
    }
};
