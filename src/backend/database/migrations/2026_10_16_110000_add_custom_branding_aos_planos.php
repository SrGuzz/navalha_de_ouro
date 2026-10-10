<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Support\Facades\DB;

/**
 * "Cores e tema do site" é recurso do Pro (e do Premium, que inclui tudo do
 * Pro). Acrescenta `custom_branding` aos planos canônicos que existirem; os
 * demais recursos de cada plano ficam como estão.
 */
return new class extends Migration
{
    private const PLANOS = ['saas-pro', 'saas-premium'];

    public function up(): void
    {
        foreach (DB::table('saas_plans')->whereIn('id', self::PLANOS)->get(['id', 'features']) as $plano) {
            $features = json_decode((string) $plano->features, true) ?: [];
            if (! in_array('custom_branding', $features, true)) {
                $features[] = 'custom_branding';
                DB::table('saas_plans')->where('id', $plano->id)->update(['features' => json_encode(array_values($features))]);
            }
        }
    }

    public function down(): void
    {
        foreach (DB::table('saas_plans')->whereIn('id', self::PLANOS)->get(['id', 'features']) as $plano) {
            $features = array_values(array_diff(json_decode((string) $plano->features, true) ?: [], ['custom_branding']));
            DB::table('saas_plans')->where('id', $plano->id)->update(['features' => json_encode($features)]);
        }
    }
};
