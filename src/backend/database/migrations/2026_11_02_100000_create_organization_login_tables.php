<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        Schema::create('organization_login_groups', function (Blueprint $t) {
            $t->string('id')->primary();
            $t->string('organization_id');
            $t->string('nome', 120);
            $t->timestamps();
            $t->unique(['id', 'organization_id'], 'login_group_org_unique');
            $t->foreign('organization_id')->references('id')->on('organizations')->restrictOnDelete();
        });
        Schema::create('organization_login_bindings', function (Blueprint $t) {
            $t->string('id')->primary();
            $t->string('group_id');
            $t->string('organization_id');
            $t->string('tenant_id');
            $t->unsignedBigInteger('user_id');
            $t->string('granted_by');
            $t->text('evidencia');
            $t->timestamp('granted_at');
            $t->timestamp('revoked_at')->nullable();
            $t->string('revoked_by')->nullable();
            $t->string('motivo')->nullable();
            $t->timestamps();
            $t->foreign(['group_id', 'organization_id'], 'login_binding_group_fk')->references(['id', 'organization_id'])->on('organization_login_groups')->restrictOnDelete();
            $t->foreign('tenant_id')->references('id')->on('tenants')->restrictOnDelete();
            $t->foreign('user_id')->references('id')->on('users')->restrictOnDelete();
            $t->index(['user_id', 'tenant_id']);
        });
        // PostgreSQL and SQLite both support partial indexes. Historical grants
        // retain their IDs; regrant never resurrects an old binding.
        DB::statement('CREATE UNIQUE INDEX login_binding_active_user ON organization_login_bindings (organization_id, user_id) WHERE revoked_at IS NULL');
        DB::statement('CREATE UNIQUE INDEX login_binding_active_unit ON organization_login_bindings (group_id, tenant_id) WHERE revoked_at IS NULL');
        Schema::create('organization_login_sessions', function (Blueprint $t) {
            $t->string('id')->primary();
            $t->string('organization_id');
            $t->string('group_id');
            // Deliberately no FK to deletable PATs: this is a permanent tombstone.
            $t->unsignedBigInteger('root_token_id')->unique();
            $t->unsignedBigInteger('root_user_id')->index();
            $t->string('root_binding_id');
            $t->timestamp('expires_at');
            $t->timestamp('revoked_at')->nullable();
            $t->string('motivo')->nullable();
            $t->timestamps();
            $t->foreign(['group_id', 'organization_id'], 'login_session_group_fk')->references(['id', 'organization_id'])->on('organization_login_groups')->restrictOnDelete();
            $t->foreign('root_binding_id')->references('id')->on('organization_login_bindings')->restrictOnDelete();
        });
        Schema::create('organization_login_exchanges', function (Blueprint $t) {
            $t->string('id')->primary();
            $t->string('organization_id')->index();
            $t->string('source_tenant_id')->index();
            $t->string('destination_tenant_id')->index();
            $t->string('source_origin');
            $t->string('destination_origin');
            $t->string('intention_hash', 64);
            $t->string('state_hash', 64);
            $t->string('code_challenge', 43);
            $t->string('code_hash', 64)->nullable()->unique();
            $t->string('session_id')->nullable()->index();
            $t->unsignedBigInteger('source_token_id')->nullable();
            $t->string('source_binding_id')->nullable()->index();
            $t->string('destination_binding_id')->nullable()->index();
            $t->timestamp('expires_at');
            $t->timestamp('authorized_at')->nullable();
            $t->timestamp('consumed_at')->nullable();
            $t->timestamps();
            $t->foreign('organization_id')->references('id')->on('organizations')->restrictOnDelete();
            $t->foreign('source_tenant_id')->references('id')->on('tenants')->restrictOnDelete();
            $t->foreign('destination_tenant_id')->references('id')->on('tenants')->restrictOnDelete();
            $t->foreign('session_id')->references('id')->on('organization_login_sessions')->restrictOnDelete();
            $t->foreign('source_binding_id')->references('id')->on('organization_login_bindings')->restrictOnDelete();
            $t->foreign('destination_binding_id')->references('id')->on('organization_login_bindings')->restrictOnDelete();
        });
        Schema::table('personal_access_tokens', function (Blueprint $t) {
            $t->string('login_rede_session_id')->nullable()->index();
            $t->string('login_rede_binding_id')->nullable();
            $t->timestamp('login_rede_blocked_at')->nullable();
            $t->foreign('login_rede_session_id')->references('id')->on('organization_login_sessions')->restrictOnDelete();
            $t->foreign('login_rede_binding_id')->references('id')->on('organization_login_bindings')->restrictOnDelete();
        });
    }

    public function down(): void
    {
        Schema::table('personal_access_tokens', function (Blueprint $t) {
            $t->dropForeign(['login_rede_session_id']);
            $t->dropForeign(['login_rede_binding_id']);
            $t->dropColumn(['login_rede_session_id', 'login_rede_binding_id', 'login_rede_blocked_at']);
        });
        Schema::dropIfExists('organization_login_exchanges');
        Schema::dropIfExists('organization_login_sessions');
        Schema::dropIfExists('organization_login_bindings');
        Schema::dropIfExists('organization_login_groups');
    }
};
