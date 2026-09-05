<?php

namespace Tests\Feature;

use App\Models\Servico;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Tests\TestCase;

class ServicoApiTest extends TestCase
{
    use RefreshDatabase;

    protected function setUp(): void
    {
        parent::setUp();
        $this->atuarComoDono();
    }

    private function criarServico(array $overrides = []): Servico
    {
        return Servico::create(array_merge([
            'id' => 's1', 'tenant_id' => 'x', 'nome' => 'Corte Clássico',
            'duracao_min' => 45, 'preco' => 65, 'comissao_pct' => 45,
            'tipo' => 'servico', 'ativo' => true, 'cobre_por_assinatura' => true,
        ], $overrides));
    }

    private function payload(array $overrides = []): array
    {
        return array_merge([
            'nome' => 'Corte Degradê',
            'duracaoMin' => 45,
            'preco' => 70,
            'comissaoPct' => 45,
            'tipo' => 'servico',
        ], $overrides);
    }

    public function test_cria_servico(): void
    {
        $this->postJson('/api/servicos', $this->payload(['cobrePorAssinatura' => true]))
            ->assertCreated()
            ->assertJsonFragment(['nome' => 'Corte Degradê', 'preco' => 70, 'cobrePorAssinatura' => true]);
    }

    public function test_edita_servico(): void
    {
        $s = $this->criarServico();

        $this->patchJson("/api/servicos/{$s->id}", [
            'nome' => 'Corte Clássico Premium',
            'duracaoMin' => 60,
            'preco' => 85,
            'comissaoPct' => 50,
            'tipo' => 'combo',
            'cobrePorAssinatura' => false,
        ])
            ->assertOk()
            ->assertJsonFragment([
                'nome' => 'Corte Clássico Premium',
                'duracaoMin' => 60,
                'preco' => 85,
                'comissaoPct' => 50,
                'tipo' => 'combo',
                'cobrePorAssinatura' => false,
            ]);
    }

    public function test_edicao_parcial_preserva_os_demais_campos(): void
    {
        // O switch do card manda só `ativo`.
        $s = $this->criarServico();

        $this->patchJson("/api/servicos/{$s->id}", ['ativo' => false])
            ->assertOk()
            ->assertJsonFragment(['ativo' => false, 'nome' => 'Corte Clássico', 'preco' => 65]);
    }

    public function test_editar_aplica_as_mesmas_regras_da_criacao(): void
    {
        $s = $this->criarServico();

        // Antes o update era frouxo e deixava passar estes valores.
        $this->patchJson("/api/servicos/{$s->id}", ['duracaoMin' => 0])
            ->assertStatus(422)
            ->assertJsonValidationErrorFor('duracaoMin');

        $this->patchJson("/api/servicos/{$s->id}", ['comissaoPct' => 300])
            ->assertStatus(422)
            ->assertJsonValidationErrorFor('comissaoPct');

        $this->patchJson("/api/servicos/{$s->id}", ['preco' => -10])
            ->assertStatus(422)
            ->assertJsonValidationErrorFor('preco');

        $s->refresh();
        $this->assertEquals(45, $s->duracao_min);
        $this->assertEquals(45, $s->comissao_pct);
    }

    public function test_recusa_tipo_invalido(): void
    {
        $this->postJson('/api/servicos', $this->payload(['tipo' => 'pacote']))
            ->assertStatus(422)
            ->assertJsonValidationErrorFor('tipo');
    }

    public function test_mensagens_de_erro_em_portugues(): void
    {
        $this->postJson('/api/servicos', $this->payload(['nome' => '', 'duracaoMin' => 1]))
            ->assertStatus(422)
            ->assertJsonFragment(['nome' => ['Informe o nome do serviço.']])
            ->assertJsonFragment(['duracaoMin' => ['A duração mínima é de 5 minutos.']]);
    }
}
