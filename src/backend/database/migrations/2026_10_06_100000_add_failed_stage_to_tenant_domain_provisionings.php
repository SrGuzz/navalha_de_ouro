<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    /** Etapa em que a ativação parou — para o acompanhamento mostrar onde falhou. */
    public function up(): void
    {
        Schema::table('tenant_domain_provisionings', function (Blueprint $table) {
            $table->string('failed_stage')->nullable()->after('status');
        });
    }

    public function down(): void
    {
        Schema::table('tenant_domain_provisionings', function (Blueprint $table) {
            $table->dropColumn('failed_stage');
        });
    }
};
