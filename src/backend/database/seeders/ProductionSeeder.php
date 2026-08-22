<?php

namespace Database\Seeders;

use Illuminate\Database\Seeder;

/**
 * ESSENCIAIS de produção/homologação — o mínimo para a plataforma operar, sem
 * NENHUM dado fictício. Idempotente (updateOrCreate/findOrCreate).
 *
 *   php artisan db:seed --class=Database\\Seeders\\ProductionSeeder --force
 *
 * O Super Admin NÃO é criado aqui (senha nunca no repositório): use
 *   php artisan platform:create-admin
 */
class ProductionSeeder extends Seeder
{
    public function run(): void
    {
        $this->call([
            SaasPlanSeeder::class,      // catálogo de planos do SaaS
            RolePermissionSeeder::class, // papéis (dono/gerente/barbeiro/recepcao/cliente)
        ]);
    }
}
