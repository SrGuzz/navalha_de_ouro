<?php

namespace Database\Seeders;

use Illuminate\Database\Seeder;

class DatabaseSeeder extends Seeder
{
    public function run(): void
    {
        $this->call([
            BarbeariaSeeder::class,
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
