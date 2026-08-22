<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

/**
 * Campos do onboarding público: flag de tenant de sistema (oculto nas listagens),
 * aceite de termos/privacidade e marca de conclusão do onboarding (observabilidade).
 */
return new class extends Migration
{
    public function up(): void
    {
        Schema::table('tenants', function (Blueprint $table) {
            $table->boolean('is_system')->default(false);
            $table->timestamp('accepted_terms_at')->nullable();
            $table->string('terms_version')->nullable();
            $table->string('privacy_version')->nullable();
            $table->timestamp('onboarding_completed_at')->nullable();
        });
    }

    public function down(): void
    {
        Schema::table('tenants', function (Blueprint $table) {
            $table->dropColumn(['is_system', 'accepted_terms_at', 'terms_version', 'privacy_version', 'onboarding_completed_at']);
        });
    }
};
