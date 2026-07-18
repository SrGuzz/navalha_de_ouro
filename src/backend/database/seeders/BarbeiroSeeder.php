<?php

namespace Database\Seeders;

use App\Models\Barbeiro;
use Illuminate\Database\Seeder;

class BarbeiroSeeder extends Seeder
{
    public function run(): void
    {
        $barbeiros = [
            ['id' => 'b1', 'nome' => 'Rafael Torres', 'iniciais' => 'RT', 'cor' => '#C9A227', 'especialidades' => 'Degradê · Navalhado', 'nota_media' => 4.9, 'avaliacoes' => 124, 'horario' => 'Ter–Sáb, 9h–19h'],
            ['id' => 'b2', 'nome' => 'Diego Nunes', 'iniciais' => 'DN', 'cor' => '#5B8DEF', 'especialidades' => 'Barba · Toalha quente', 'nota_media' => 4.8, 'avaliacoes' => 98, 'horario' => 'Seg–Sex, 8h–18h'],
            ['id' => 'b3', 'nome' => 'Caio Martins', 'iniciais' => 'CM', 'cor' => '#3FA96F', 'especialidades' => 'Corte clássico · Infantil', 'nota_media' => 4.7, 'avaliacoes' => 86, 'horario' => 'Ter–Sáb, 10h–20h'],
            ['id' => 'b4', 'nome' => 'André Luz', 'iniciais' => 'AL', 'cor' => '#B36AE2', 'especialidades' => 'Colorimetria · Camuflagem', 'nota_media' => 4.9, 'avaliacoes' => 77, 'horario' => 'Qua–Dom, 9h–19h'],
        ];

        foreach ($barbeiros as $b) {
            Barbeiro::updateOrCreate(['id' => $b['id']], array_merge($b, [
                'barbearia_id' => config('barbearia.id'),
                'ativo' => true,
            ]));
        }
    }
}
