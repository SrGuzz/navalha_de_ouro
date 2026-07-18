<?php

namespace Database\Seeders;

use Illuminate\Database\Seeder;
use Spatie\Permission\Models\Role;

class RolePermissionSeeder extends Seeder
{
    public function run(): void
    {
        foreach (['dono', 'gerente', 'barbeiro', 'recepcao', 'cliente'] as $role) {
            Role::findOrCreate($role, 'web');
        }
    }
}
