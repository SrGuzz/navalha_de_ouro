<?php

namespace Database\Seeders;

use App\Models\User;
use Illuminate\Database\Seeder;
use Illuminate\Support\Facades\Hash;

class UserSeeder extends Seeder
{
    public function run(): void
    {
        // Senha padrão da demonstração (igual à tela de login do SPA).
        $senha = Hash::make('senha1234');

        $usuarios = [
            ['nome' => 'Ricardo Amaral', 'email' => 'ricardo@navalhadeouro.com.br', 'role' => 'dono', 'barbeiro_id' => null],
            ['nome' => 'Paula Siqueira', 'email' => 'paula@navalhadeouro.com.br', 'role' => 'gerente', 'barbeiro_id' => null],
            ['nome' => 'Camila Duarte', 'email' => 'camila@navalhadeouro.com.br', 'role' => 'recepcao', 'barbeiro_id' => null],
            ['nome' => 'Rafael Torres', 'email' => 'rafael@navalhadeouro.com.br', 'role' => 'barbeiro', 'barbeiro_id' => 'b1'],
            ['nome' => 'Diego Nunes', 'email' => 'diego@navalhadeouro.com.br', 'role' => 'barbeiro', 'barbeiro_id' => 'b2'],
            ['nome' => 'André Luz', 'email' => 'andre@navalhadeouro.com.br', 'role' => 'barbeiro', 'barbeiro_id' => 'b4'],
        ];

        foreach ($usuarios as $u) {
            $user = User::updateOrCreate(
                ['email' => $u['email']],
                [
                    'tenant_id' => config('tenant.default_id'),
                    'name' => $u['nome'], 'password' => $senha, 'barbeiro_id' => $u['barbeiro_id'],
                ],
            );
            $user->syncRoles([$u['role']]);
        }
    }
}
