<?php

namespace Database\Factories;

use App\Models\Avaliacao;
use Database\Factories\Support\PtBrFactory;

/**
 * @extends PtBrFactory<Avaliacao>
 */
class AvaliacaoFactory extends PtBrFactory
{
    protected $model = Avaliacao::class;

    public function definition(): array
    {
        // Distribuição realista: maioria 5 e 4 estrelas, cauda pequena abaixo.
        $estrelas = $this->faker->randomElement([5, 5, 5, 5, 4, 4, 4, 3, 3, 2]);

        return [
            'tenant_id' => $this->tenantId(),
            'cliente_id' => null,
            'agendamento_id' => null,
            'barbeiro_id' => $this->faker->randomElement(['b1', 'b2', 'b3', 'b4']),
            'estrelas' => $estrelas,
            'comentario' => $this->faker->optional(0.6)->randomElement(
                $estrelas >= 4 ? [
                    'Atendimento impecável, saí muito satisfeito.',
                    'Melhor degradê da região, recomendo demais.',
                    'Pontual e caprichoso, virei cliente fiel.',
                    'Ambiente agradável e corte perfeito.',
                    'Barba alinhada com toalha quente, top.',
                    'Profissional atencioso, entendeu bem o que eu queria.',
                ] : [
                    'Corte bom, mas a espera passou do horário marcado.',
                    'Ficou ok, esperava um acabamento melhor na barba.',
                    'Atendimento correto, sem nada de excepcional.',
                    'Demorou mais do que o combinado.',
                ]
            ),
        ];
    }
}
