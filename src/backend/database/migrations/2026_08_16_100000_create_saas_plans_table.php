<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

/**
 * Planos comerciais que a PLATAFORMA oferece às barbearias (cobrança do SaaS).
 * NÃO confundir com `planos` (fidelidade que a barbearia oferece aos clientes).
 */
return new class extends Migration
{
    public function up(): void
    {
        Schema::create('saas_plans', function (Blueprint $table) {
            $table->string('id')->primary();
            $table->string('nome');
            $table->decimal('preco', 10, 2)->default(0);
            $table->unsignedInteger('max_barbers')->nullable();
            $table->unsignedInteger('max_users')->nullable();
            $table->unsignedInteger('max_whatsapp_messages')->nullable();
            $table->boolean('allow_custom_whatsapp')->default(false);
            $table->boolean('allow_online_payments')->default(false);
            $table->json('features')->nullable();
            $table->boolean('ativo')->default(true);
            $table->timestamps();
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('saas_plans');
    }
};
