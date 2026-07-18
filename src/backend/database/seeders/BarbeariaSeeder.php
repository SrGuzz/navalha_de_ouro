<?php

namespace Database\Seeders;

use App\Models\Barbearia;
use Illuminate\Database\Seeder;

class BarbeariaSeeder extends Seeder
{
    public function run(): void
    {
        Barbearia::updateOrCreate(['id' => config('barbearia.id')], [
            'nome' => 'Barbearia Navalha de Ouro',
            'cnpj' => '23.481.902/0001-77',
            'whatsapp' => '(11) 97430-8821',
            'endereco' => 'Rua dos Pinheiros, 742 — Pinheiros, São Paulo/SP',
        ]);
    }
}
