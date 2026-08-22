<?php

namespace Database\Seeders;

use Illuminate\Database\Seeder;

/**
 * Seed de DESENVOLVIMENTO/DEMO — dados fictícios completos. NUNCA roda em
 * produção (para essenciais use ProductionSeeder + platform:create-admin).
 */
class DatabaseSeeder extends Seeder
{
    public function run(): void
    {
        if (app()->environment('production')) {
            $this->command?->warn(
                'Produção: dados fictícios bloqueados. Use ProductionSeeder e platform:create-admin.'
            );

            return;
        }

        $this->call([
            SaasPlanSeeder::class,
            TenantSeeder::class,
            PlatformAdminSeeder::class,
            RolePermissionSeeder::class,
            BarbeiroSeeder::class,
            ServicoSeeder::class,
            PlanoSeeder::class,
            ClienteSeeder::class,
            AssinaturaSeeder::class,
            AgendamentoSeeder::class,
            ProdutoSeeder::class,
            ComandaSeeder::class,
            UserSeeder::class,
            // Volume fictício por cima do núcleo canônico (roda 1x, guardado).
            DadosFicticiosSeeder::class,
        ]);
    }
}
