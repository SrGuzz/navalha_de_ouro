<?php

namespace Tests\Feature;

use App\Models\Agendamento;
use App\Models\Servico;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Carbon;
use Tests\TestCase;

class ServicosMaisUsadosTest extends TestCase
{
    use RefreshDatabase;

    private int $seq = 0;

    private function servico(string $id, array $overrides = []): Servico
    {
        return Servico::create(array_merge([
            'id' => $id, 'nome' => "Serviço {$id}", 'duracao_min' => 30, 'preco' => 50,
            'comissao_pct' => 40, 'tipo' => 'servico', 'ativo' => true, 'cobre_por_assinatura' => false,
        ], $overrides));
    }

    private function agendar(string $servicoId, int $vezes, string $status = 'concluido', int $diasAtras = 3): void
    {
        $data = Carbon::now(config('tenant.timezone'))->subDays($diasAtras)->toDateString();
        for ($i = 0; $i < $vezes; $i++) {
            Agendamento::create([
                'id' => 'ag'.(++$this->seq), 'barbeiro_id' => $this->barbeiroId(), 'servico_id' => $servicoId,
                'servico_nome' => 'x', 'data' => $data, 'inicio_min' => 600 + $this->seq,
                'duracao_min' => 30, 'status' => $status,
            ]);
        }
    }

    public function test_ordena_pelos_mais_agendados_sem_expor_contagens(): void
    {
        $this->servico('corte');
        $this->servico('barba');
        $this->servico('sobrancelha');
        $this->agendar('corte', 2);
        $this->agendar('barba', 5);
        $this->agendar('sobrancelha', 1, 'noshow'); // no-show conta

        $this->getJson('/api/servicos/mais-usados')
            ->assertOk()
            ->assertExactJson(['ids' => ['barba', 'corte', 'sobrancelha']]);
    }

    public function test_ignora_cancelados_antigos_inativos_e_excluidos(): void
    {
        $this->servico('corte');
        $this->servico('inativo', ['ativo' => false]);
        $this->servico('excluido')->delete();
        $this->servico('antigo');
        $this->agendar('corte', 1);
        $this->agendar('corte', 9, 'cancelado');
        $this->agendar('inativo', 4);
        $this->agendar('excluido', 4);
        $this->agendar('antigo', 4, 'concluido', 120);

        $this->getJson('/api/servicos/mais-usados')
            ->assertOk()
            ->assertExactJson(['ids' => ['corte']]);
    }

    public function test_respeita_o_limite(): void
    {
        foreach (['a', 'b', 'c'] as $i => $id) {
            $this->servico($id);
            $this->agendar($id, 3 - $i);
        }

        $this->getJson('/api/servicos/mais-usados?limite=2')
            ->assertOk()
            ->assertExactJson(['ids' => ['a', 'b']]);
    }

    public function test_nao_mistura_servicos_de_outra_barbearia(): void
    {
        $this->servico('corte');
        $this->agendar('corte', 1);

        $outra = $this->criarTenant('outra', 'outra');
        $atual = $this->tenant;
        $this->comoTenant($outra);
        $this->servico('dela');
        $this->agendar('dela', 10);
        $this->comoTenant($atual);

        $this->getJson('/api/servicos/mais-usados')
            ->assertOk()
            ->assertExactJson(['ids' => ['corte']]);
    }
}
