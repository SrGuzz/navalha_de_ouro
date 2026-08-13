<?php

namespace Database\Factories;

use App\Models\Comanda;
use Database\Factories\Support\PtBrFactory;

/**
 * @extends PtBrFactory<Comanda>
 *
 * Gera comandas fechadas (histórico de caixa). Os itens são criados pelo
 * seeder, que conhece serviços e produtos reais do catálogo.
 */
class ComandaFactory extends PtBrFactory
{
    protected $model = Comanda::class;

    public function definition(): array
    {
        return [
            'barbearia_id' => $this->barbearia(),
            'numero' => '#'.$this->faker->unique()->numerify('0###'),
            'cliente_id' => null,
            'cliente_nome' => $this->nomeCompleto(),
            'barbeiro_id' => $this->faker->randomElement(['b1', 'b2', 'b3', 'b4']),
            'barbeiro_nome' => $this->nomeCompleto(),
            'status' => 'fechada',
            'assinante' => false,
        ];
    }

    public function aberta(): static
    {
        return $this->state(fn () => ['status' => 'aberta']);
    }
}
