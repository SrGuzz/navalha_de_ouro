<?php

namespace Database\Seeders;

use App\Models\Barbeiro;
use App\Support\Expediente;
use Illuminate\Database\Seeder;

class BarbeiroSeeder extends Seeder
{
    public function run(): void
    {
        // dias: 0 = domingo … 6 = sábado. O rótulo `horario` é derivado destes
        // campos, então texto exibido e regra aplicada não podem divergir.
        $barbeiros = [
            ['id' => 'b1', 'nome' => 'Rafael Torres', 'iniciais' => 'RT', 'cor' => '#C9A227', 'especialidades' => 'Degradê · Navalhado', 'nota_media' => 4.9, 'avaliacoes' => 124, 'dias' => [2, 3, 4, 5, 6], 'inicio' => 540, 'fim' => 1140],
            ['id' => 'b2', 'nome' => 'Diego Nunes', 'iniciais' => 'DN', 'cor' => '#5B8DEF', 'especialidades' => 'Barba · Toalha quente', 'nota_media' => 4.8, 'avaliacoes' => 98, 'dias' => [1, 2, 3, 4, 5], 'inicio' => 480, 'fim' => 1080],
            ['id' => 'b3', 'nome' => 'Caio Martins', 'iniciais' => 'CM', 'cor' => '#3FA96F', 'especialidades' => 'Corte clássico · Infantil', 'nota_media' => 4.7, 'avaliacoes' => 86, 'dias' => [2, 3, 4, 5, 6], 'inicio' => 600, 'fim' => 1200],
            ['id' => 'b4', 'nome' => 'André Luz', 'iniciais' => 'AL', 'cor' => '#B36AE2', 'especialidades' => 'Colorimetria · Camuflagem', 'nota_media' => 4.9, 'avaliacoes' => 77, 'dias' => [3, 4, 5, 6], 'inicio' => 540, 'fim' => 1140],
        ];

        foreach ($barbeiros as $b) {
            Barbeiro::updateOrCreate(['id' => $b['id']], [
                'tenant_id' => config('tenant.default_id'),
                'nome' => $b['nome'],
                'iniciais' => $b['iniciais'],
                'cor' => $b['cor'],
                'especialidades' => $b['especialidades'],
                'nota_media' => $b['nota_media'],
                'avaliacoes' => $b['avaliacoes'],
                'dias_trabalho' => $b['dias'],
                'inicio_min' => $b['inicio'],
                'fim_min' => $b['fim'],
                'horario' => Expediente::rotuloEscala($b['dias'], $b['inicio'], $b['fim']),
                'ativo' => true,
            ]);
        }
    }
}
