<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        Schema::table('clientes', function (Blueprint $table) {
            // Intenção durável, sem expiração automática: timeout não prova
            // que o provedor deixou de criar/cobrar a assinatura.
            $table->string('membership_intent_token', 64)->nullable();
            $table->string('membership_intent_plano_id')->nullable();
            $table->string('membership_intent_card_id')->nullable();
            $table->timestamp('membership_intent_started_at')->nullable();
        });
    }

    public function down(): void
    {
        Schema::table('clientes', fn (Blueprint $table) => $table->dropColumn([
            'membership_intent_token', 'membership_intent_plano_id', 'membership_intent_card_id', 'membership_intent_started_at',
        ]));
    }
};
