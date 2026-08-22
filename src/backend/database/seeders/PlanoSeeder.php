<?php

namespace Database\Seeders;

use App\Models\Plano;
use App\Models\PlanoServico;
use Illuminate\Database\Seeder;

class PlanoSeeder extends Seeder
{
    public function run(): void
    {
        $planos = [
            [
                'id' => 'p1', 'nome' => 'Plano Barba', 'preco_mensal' => 79, 'ciclo' => 'mensal',
                'beneficios_extras' => 'Agendamento prioritário',
                'itens' => [
                    ['servico_id' => 's3', 'servico_nome' => 'Barba Completa', 'quantidade' => 4],
                ],
            ],
            [
                'id' => 'p2', 'nome' => 'Plano Clube', 'preco_mensal' => 129, 'ciclo' => 'mensal',
                'beneficios_extras' => '10% off em produtos · agendamento prioritário',
                'itens' => [
                    ['servico_id' => 's2', 'servico_nome' => 'Corte (Clássico ou Degradê)', 'quantidade' => 4],
                    ['servico_id' => 's3', 'servico_nome' => 'Barba Completa', 'quantidade' => 2],
                    ['servico_id' => 's5', 'servico_nome' => 'Sobrancelha', 'quantidade' => null],
                ],
            ],
            [
                'id' => 'p3', 'nome' => 'Plano Premium', 'preco_mensal' => 199, 'ciclo' => 'mensal',
                'beneficios_extras' => '15% off em produtos',
                'itens' => [
                    ['servico_id' => 's2', 'servico_nome' => 'Corte (Clássico ou Degradê)', 'quantidade' => null],
                    ['servico_id' => 's3', 'servico_nome' => 'Barba Completa', 'quantidade' => 4],
                    ['servico_id' => 's7', 'servico_nome' => 'Hidratação capilar', 'quantidade' => 1],
                ],
            ],
        ];

        foreach ($planos as $p) {
            $itens = $p['itens'];
            unset($p['itens']);

            $plano = Plano::updateOrCreate(['id' => $p['id']], array_merge($p, [
                'tenant_id' => config('tenant.default_id'),
            ]));

            $plano->itens()->delete();
            foreach ($itens as $item) {
                PlanoServico::create(array_merge($item, ['plano_id' => $plano->id]));
            }
        }
    }
}
