<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    /** Quando o cliente confirmou o e-mail por código (nulo nas contas antigas/Google). */
    public function up(): void
    {
        Schema::table('clientes', function (Blueprint $table) {
            $table->timestamp('email_verificado_em')->nullable()->after('email');
        });
    }

    public function down(): void
    {
        Schema::table('clientes', function (Blueprint $table) {
            $table->dropColumn('email_verificado_em');
        });
    }
};
