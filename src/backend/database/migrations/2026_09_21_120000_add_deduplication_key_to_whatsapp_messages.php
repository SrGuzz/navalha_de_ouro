<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        Schema::table('whatsapp_messages', function (Blueprint $table) {
            $table->string('deduplication_key')->nullable()->after('recipient');
            $table->unique(
                ['tenant_id', 'deduplication_key'],
                'whatsapp_messages_tenant_dedup_unique',
            );
        });
    }

    public function down(): void
    {
        Schema::table('whatsapp_messages', function (Blueprint $table) {
            $table->dropUnique('whatsapp_messages_tenant_dedup_unique');
            $table->dropColumn('deduplication_key');
        });
    }
};
