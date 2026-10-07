<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    /** Quantos clientes a barbearia pode ter no plano (null = ilimitado). */
    public function up(): void
    {
        Schema::table('saas_plans', function (Blueprint $table) {
            $table->unsignedInteger('max_clients')->nullable()->after('max_users');
        });
    }

    public function down(): void
    {
        Schema::table('saas_plans', function (Blueprint $table) {
            $table->dropColumn('max_clients');
        });
    }
};
