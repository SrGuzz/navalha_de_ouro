<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

/**
 * Conta WhatsApp PRÓPRIA do tenant (modo whatsapp_mode = tenant). O access_token
 * é cifrado no model (cast 'encrypted'). phone_number_id é único: o webhook
 * resolve o tenant por ele.
 */
return new class extends Migration
{
    public function up(): void
    {
        Schema::create('whatsapp_accounts', function (Blueprint $table) {
            $table->string('id')->primary();
            $table->string('tenant_id')->index();
            $table->string('provider')->default('meta');
            $table->string('waba_id')->nullable();
            $table->string('phone_number_id')->unique();
            $table->string('business_id')->nullable();
            $table->text('access_token'); // cifrado no model
            $table->string('phone_number')->nullable();
            $table->string('display_name')->nullable();
            $table->string('status')->default('active');
            $table->timestamps();
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('whatsapp_accounts');
    }
};
