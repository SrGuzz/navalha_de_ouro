<?php

namespace Database\Seeders;

use App\Models\Barbearia;
use App\Support\Expediente;
use Illuminate\Database\Seeder;

class BarbeariaSeeder extends Seeder
{
    public function run(): void
    {
        $barbearia = Barbearia::updateOrCreate(['id' => config('barbearia.id')], [
            'nome' => 'Barbearia Navalha de Ouro',
            'cnpj' => '23.481.902/0001-77',
            'whatsapp' => '(11) 97430-8821',
            'endereco' => 'Rua dos Pinheiros, 742 — Pinheiros, São Paulo/SP',
        ]);

        // Só semeia o expediente na primeira vez: reexecutar o seeder (o
        // entrypoint roda a cada boot) não pode desfazer o que foi ajustado
        // na tela de Configurações.
        if (empty($barbearia->horarios)) {
            $barbearia->update(['horarios' => Expediente::horariosPadrao()]);
        }
    }
}
