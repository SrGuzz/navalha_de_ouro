<?php

namespace Database\Seeders;

use App\Models\Comanda;
use Illuminate\Database\Seeder;

class ComandaSeeder extends Seeder
{
    public function run(): void
    {
        $comandas = [
            [
                'id' => 'cd1', 'numero' => '#0147', 'cliente_id' => 'c1', 'cliente_nome' => 'Thiago Prado',
                'barbeiro_id' => 'b1', 'barbeiro_nome' => 'Rafael Torres', 'status' => 'aberta', 'assinante' => true,
                'itens' => [
                    ['id' => 'i1', 'nome' => 'Corte + Barba', 'tipo' => 'servico', 'valor' => 0, 'coberto' => true, 'observacao' => 'Incluído no plano — Plano Clube'],
                    ['id' => 'i2', 'nome' => 'Cerveja artesanal Lager', 'tipo' => 'produto', 'valor' => 18, 'coberto' => false, 'observacao' => 'Consumo no salão'],
                    ['id' => 'i3', 'nome' => 'Pomada Modeladora 120g', 'tipo' => 'produto', 'valor' => 40.5, 'coberto' => false, 'observacao' => '10% off assinante (de R$ 45,00)'],
                ],
            ],
            [
                'id' => 'cd2', 'numero' => '#0148', 'cliente_id' => 'c13', 'cliente_nome' => 'Pedro Zanetti',
                'barbeiro_id' => 'b2', 'barbeiro_nome' => 'Diego Nunes', 'status' => 'aberta', 'assinante' => false,
                'itens' => [
                    ['id' => 'i4', 'nome' => 'Corte + Barba', 'tipo' => 'servico', 'valor' => 65, 'coberto' => false, 'observacao' => null],
                ],
            ],
            [
                'id' => 'cd3', 'numero' => '#0149', 'cliente_id' => 'c6', 'cliente_nome' => 'Samuel Braga',
                'barbeiro_id' => 'b3', 'barbeiro_nome' => 'Caio Martins', 'status' => 'aberta', 'assinante' => true,
                'itens' => [
                    ['id' => 'i5', 'nome' => 'Sobrancelha', 'tipo' => 'servico', 'valor' => 18, 'coberto' => false, 'observacao' => null],
                ],
            ],
            [
                'id' => 'cd4', 'numero' => '#0150', 'cliente_id' => 'c21', 'cliente_nome' => 'Válter Nogueira',
                'barbeiro_id' => 'b4', 'barbeiro_nome' => 'André Luz', 'status' => 'aberta', 'assinante' => false,
                'itens' => [
                    ['id' => 'i6', 'nome' => 'Corte Clássico', 'tipo' => 'servico', 'valor' => 55, 'coberto' => false, 'observacao' => null],
                ],
            ],
        ];

        foreach ($comandas as $c) {
            $itens = $c['itens'];
            unset($c['itens']);

            $comanda = Comanda::updateOrCreate(['id' => $c['id']], array_merge($c, [
                'tenant_id' => config('tenant.default_id'),
            ]));

            $comanda->itens()->delete();
            foreach ($itens as $item) {
                $comanda->itens()->create($item);
            }
        }
    }
}
