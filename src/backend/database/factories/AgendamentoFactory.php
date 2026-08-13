<?php

namespace Database\Factories;

use App\Models\Agendamento;
use Database\Factories\Support\PtBrFactory;

/**
 * @extends PtBrFactory<Agendamento>
 *
 * Os defaults produzem um horário coerente para hoje; o seeder de volume
 * sobrescreve cliente/serviço/barbeiro/data para montar uma agenda realista
 * sem sobreposição. Os states servem para uso em testes.
 */
class AgendamentoFactory extends PtBrFactory
{
    protected $model = Agendamento::class;

    public function definition(): array
    {
        // Início em passos de 30min dentro do horário comercial (9h–19h).
        $inicio = $this->faker->numberBetween(18, 36) * 30;

        return [
            'barbearia_id' => $this->barbearia(),
            'cliente_id' => null,
            'cliente_nome' => $this->nomeCompleto(),
            'servico_id' => null,
            'servico_nome' => 'Corte Clássico',
            'barbeiro_id' => $this->faker->randomElement(['b1', 'b2', 'b3', 'b4']),
            'data' => now()->toDateString(),
            'inicio_min' => $inicio,
            'duracao_min' => 45,
            'status' => 'agendado',
            'pago' => false,
            'assinante' => false,
            'observacoes' => null,
            'forma_pagamento' => null,
        ];
    }

    public function concluido(): static
    {
        return $this->state(fn () => [
            'status' => 'concluido',
            'pago' => true,
            'forma_pagamento' => $this->faker->randomElement(['pix', 'cartao', 'dinheiro']),
        ]);
    }

    public function noshow(): static
    {
        return $this->state(fn () => ['status' => 'noshow', 'pago' => false]);
    }

    public function confirmado(): static
    {
        return $this->state(fn () => ['status' => 'confirmado']);
    }

    public function cancelado(): static
    {
        return $this->state(fn () => ['status' => 'cancelado']);
    }
}
