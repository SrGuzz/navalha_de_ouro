<?php

namespace Database\Factories;

use App\Models\Agendamento;
use App\Models\Barbeiro;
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
            'tenant_id' => $this->tenantId(),
            'cliente_id' => null,
            'cliente_nome' => $this->nomeCompleto(),
            'servico_id' => null,
            'servico_nome' => 'Corte Clássico',
            // Um barbeiro que EXISTE no tenant (barbeiro_id tem FK) — o seeder de
            // volume sobrescreve com a equipe real.
            'barbeiro_id' => fn () => self::barbeiroDoTenant(),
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

    /** Um barbeiro do tenant atual; cria um se o tenant ainda não tiver. */
    public static function barbeiroDoTenant(): string
    {
        return Barbeiro::query()->value('id') ?? Barbeiro::create([
            'nome' => 'Barbeiro Teste', 'iniciais' => 'BT', 'cor' => '#C9A227',
            'especialidades' => 'Corte', 'horario' => 'Seg–Sáb', 'ativo' => true,
            'dias_trabalho' => [0, 1, 2, 3, 4, 5, 6], 'inicio_min' => 480, 'fim_min' => 1200,
        ])->id;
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
