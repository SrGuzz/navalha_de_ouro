<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Str;

/**
 * Quem já tinha personalizado o site (tema ou cor diferente do padrão) ganha
 * o tema "Meu tema" com essa escolha, já marcado como ativo — o site continua
 * igual. Só insere; rodar de novo não duplica.
 */
return new class extends Migration
{
    public function up(): void
    {
        DB::table('tenants')
            ->whereNull('tema_site_id')
            ->where(fn ($q) => $q->where('tema_site', '!=', 'escuro')->orWhereNotNull('cor_destaque'))
            ->orderBy('id')
            ->each(function (object $tenant) {
                if (DB::table('temas_site')->where('tenant_id', $tenant->id)->exists()) {
                    return;
                }

                $id = (string) Str::ulid();
                DB::table('temas_site')->insert([
                    'id' => $id,
                    'tenant_id' => $tenant->id,
                    'nome' => 'Meu tema',
                    'tema' => in_array($tenant->tema_site, ['escuro', 'claro', 'automatico'], true) ? $tenant->tema_site : 'escuro',
                    'cor_destaque' => $tenant->cor_destaque,
                    'created_at' => now(),
                    'updated_at' => now(),
                ]);
                DB::table('tenants')->where('id', $tenant->id)->update(['tema_site_id' => $id]);
            });
    }

    public function down(): void
    {
        // Só dados: a migration da tabela remove tudo no rollback.
    }
};
