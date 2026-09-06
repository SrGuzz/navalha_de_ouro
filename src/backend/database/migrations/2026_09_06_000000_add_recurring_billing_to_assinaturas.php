<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        Schema::create('customer_cards', function (Blueprint $table) {
            $table->string('id')->primary();
            $table->string('tenant_id')->index();
            $table->string('cliente_id')->index();
            $table->string('payment_account_id')->index();
            $table->string('provider')->default('asaas');
            $table->text('provider_token');
            $table->string('brand', 30)->nullable();
            $table->string('last_four', 4);
            $table->unsignedTinyInteger('expiry_month');
            $table->unsignedSmallInteger('expiry_year');
            $table->string('holder_name', 120);
            $table->boolean('is_default')->default(false);
            $table->timestamps();
            $table->softDeletes();

            $table->index(['tenant_id', 'cliente_id', 'deleted_at'], 'customer_cards_cliente_ativos');
        });

        Schema::table('assinaturas', function (Blueprint $table) {
            $table->string('provider')->nullable()->after('proxima_cobranca');
            $table->string('provider_subscription_id')->nullable()->after('provider');
            $table->string('customer_card_id')->nullable()->after('provider_subscription_id');
            $table->date('next_due_date')->nullable()->after('customer_card_id');
            $table->timestamp('canceled_at')->nullable()->after('next_due_date');

            $table->unique(['provider', 'provider_subscription_id'], 'assinaturas_provider_subscription_unique');
        });
    }

    public function down(): void
    {
        Schema::table('assinaturas', function (Blueprint $table) {
            $table->dropUnique('assinaturas_provider_subscription_unique');
            $table->dropColumn(['provider', 'provider_subscription_id', 'customer_card_id', 'next_due_date', 'canceled_at']);
        });

        Schema::dropIfExists('customer_cards');
    }
};
