<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        Schema::create('plano_benefit_versions', function (Blueprint $table) {
            $table->id();
            $table->string('tenant_id');
            $table->string('plano_id');
            $table->unsignedInteger('number');
            $table->json('items');
            $table->timestamp('created_at')->useCurrent();
            $table->unique(['plano_id', 'number']);
            $table->foreign('tenant_id')->references('id')->on('tenants')->restrictOnDelete();
            $table->foreign('plano_id')->references('id')->on('planos')->restrictOnDelete();
        });
        Schema::table('plano_servico', fn (Blueprint $t) => $t->json('professional_rule')->nullable());
        foreach (['planos', 'assinaturas', 'agendamentos'] as $name) {
            Schema::table($name, fn (Blueprint $t) => $t->foreignId('benefit_version_id')->nullable()->constrained('plano_benefit_versions')->restrictOnDelete());
        }
        Schema::table('agendamentos', fn (Blueprint $t) => $t->string('benefit_group_id', 64)->nullable());
        Schema::table('clientes', fn (Blueprint $t) => $t->foreignId('membership_intent_benefit_version_id')->nullable()->constrained('plano_benefit_versions')->restrictOnDelete());
    }

    public function down(): void
    {
        Schema::table('clientes', fn (Blueprint $t) => $t->dropConstrainedForeignId('membership_intent_benefit_version_id'));
        Schema::table('agendamentos', fn (Blueprint $t) => $t->dropColumn('benefit_group_id'));
        foreach (['agendamentos', 'assinaturas', 'planos'] as $name) {
            Schema::table($name, fn (Blueprint $t) => $t->dropConstrainedForeignId('benefit_version_id'));
        }
        Schema::table('plano_servico', fn (Blueprint $t) => $t->dropColumn('professional_rule'));
        Schema::dropIfExists('plano_benefit_versions');
    }
};
