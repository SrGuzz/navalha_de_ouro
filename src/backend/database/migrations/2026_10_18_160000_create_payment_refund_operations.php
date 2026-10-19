<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        Schema::create('payment_refund_operations', function (Blueprint $table) {
            $table->string('id')->primary();
            $table->string('tenant_id')->index();
            $table->foreign('tenant_id')->references('id')->on('tenants')->restrictOnDelete();
            $table->string('payment_id')->unique();
            $table->foreign('payment_id')->references('id')->on('payments')->restrictOnDelete();
            // Deliberately retained after deletion of the appointment.
            $table->string('agendamento_id')->nullable()->index();
            $table->string('status')->index();
            $table->decimal('amount', 12, 2);
            $table->decimal('confirmed_amount', 12, 2)->default(0);
            $table->decimal('legacy_accounted_amount', 12, 2)->default(0);
            $table->boolean('legacy')->default(false);
            $table->boolean('needs_verification')->default(true);
            $table->unsignedInteger('attempt_version')->default(1);
            $table->unsignedInteger('observation_version')->default(0);
            $table->string('claim_token');
            $table->json('intent')->nullable();
            $table->json('attempts')->nullable();
            $table->json('evidence')->nullable();
            $table->timestamp('requested_at')->nullable();
            $table->timestamp('accepted_at')->nullable();
            $table->timestamp('completed_at')->nullable();
            $table->timestamp('checked_at')->nullable();
            $table->timestamp('finalized_at')->nullable();
            $table->timestamp('legacy_refunded_at')->nullable();
            $table->timestamps();
        });
        Schema::create('payment_refund_movements', function (Blueprint $table) {
            $table->string('id')->primary();
            $table->string('tenant_id')->index();
            $table->foreign('tenant_id')->references('id')->on('tenants')->restrictOnDelete();
            $table->string('operation_id');
            $table->foreign('operation_id')->references('id')->on('payment_refund_operations')->restrictOnDelete();
            $table->decimal('amount', 12, 2);
            $table->decimal('cumulative_amount', 12, 2);
            $table->timestamp('observed_at')->index();
            $table->timestamps();
            $table->unique(['operation_id', 'cumulative_amount'], 'refund_movement_cumulative_unique');
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('payment_refund_movements');
        Schema::dropIfExists('payment_refund_operations');
    }
};
