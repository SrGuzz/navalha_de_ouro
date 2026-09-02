<?php

namespace Database\Factories;

use App\Models\Cliente;
use Database\Factories\Support\PtBrFactory;

/**
 * @extends PtBrFactory<Cliente>
 */
class ClienteFactory extends PtBrFactory
{
    protected $model = Cliente::class;

    public function definition(): array
    {
        // Clientela majoritariamente masculina (barbearia), com uma parcela
        // feminina. Tempo de casa e nº de visitas correlacionados: quem é
        // cliente há mais tempo tende a ter mais visitas e mais selos.
        $desde = $this->faker->dateTimeBetween('-3 years', '-1 month');
        $mesesDeCasa = max(1, (int) $desde->diff(now())->days / 30);
        $visitas = min(60, $this->faker->numberBetween(1, (int) (2 * $mesesDeCasa)));

        return [
            'tenant_id' => $this->tenantId(),
            'nome' => $this->nomeCompleto($this->faker->boolean(85) ? 'male' : 'female'),
            'telefone' => $this->telefone(),
            'email' => $this->faker->optional(0.6)->freeEmail(),
            // CPF válido (só dígitos) — necessário para cobrança PIX no Asaas.
            'cpf' => $this->faker->cpf(false),
            'cliente_desde' => $desde->format('Y-m-d'),
            'visitas' => $visitas,
            // ~25% já teve alguma falta.
            'faltas' => $this->faker->optional(0.25, 0)->numberBetween(1, 3),
            'observacoes' => $this->faker->optional(0.2)->randomElement([
                'Prefere atendimento no fim da tarde.',
                'Sensível na nuca — evitar máquina muito baixa.',
                'Costuma remarcar em cima da hora.',
                'Gosta de conversar pouco durante o corte.',
                'Alérgico a alguns pós-barba — confirmar produto.',
                'Sempre pede café sem açúcar na chegada.',
            ]),
            'preferencias' => null,
            'plano_id' => null,
            'fidelidade_selos' => $this->faker->numberBetween(0, min(9, max(0, (int) ($visitas / 3)))),
            // Maioria sem créditos; alguns com saldo de reembolso.
            'creditos' => $this->faker->optional(0.12, 0)->randomElement([20, 40, 55, 75]),
        ];
    }

    /**
     * Telefone celular de São Paulo em formato realista e único dentro do lote
     * (respeita o índice único tenant_id + telefone).
     */
    private function telefone(): string
    {
        return '(11) 9'.$this->faker->unique()->numerify('####-####');
    }
}
