<?php

namespace Tests\Feature;

use App\Models\Agendamento;
use App\Models\Avaliacao;
use App\Models\Barbeiro;
use App\Models\Cliente;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Tests\TestCase;

class AvaliacaoApiTest extends TestCase
{
    use RefreshDatabase;

    protected function setUp(): void
    {
        parent::setUp();

        Barbeiro::create([
            'id' => 'b1', 'tenant_id' => 'x', 'nome' => 'Rafael Torres', 'iniciais' => 'RT',
            'cor' => '#C9A227', 'especialidades' => 'Degradê', 'nota_media' => 4.0, 'avaliacoes' => 10,
            'horario' => 'Ter–Sáb', 'ativo' => true, 'dias_trabalho' => [2, 3, 4, 5, 6],
            'inicio_min' => 540, 'fim_min' => 1140,
        ]);

        Cliente::create([
            'id' => 'c1', 'tenant_id' => 'x', 'nome' => 'Thiago Prado', 'telefone' => '(11) 90000-0000',
            'cliente_desde' => '2023-01-01', 'visitas' => 5, 'faltas' => 0, 'fidelidade_selos' => 3, 'creditos' => 0,
        ]);

        // Atendimento concluído (avaliável) e um ainda agendado (não avaliável).
        Agendamento::create([
            'id' => 'ag1', 'tenant_id' => 'x', 'cliente_id' => 'c1', 'barbeiro_id' => 'b1',
            'servico_nome' => 'Corte', 'data' => '2026-07-07', 'inicio_min' => 600, 'duracao_min' => 45,
            'status' => 'concluido',
        ]);
        Agendamento::create([
            'id' => 'ag2', 'tenant_id' => 'x', 'cliente_id' => 'c1', 'barbeiro_id' => 'b1',
            'servico_nome' => 'Corte', 'data' => '2026-07-08', 'inicio_min' => 600, 'duracao_min' => 45,
            'status' => 'agendado',
        ]);
    }

    public function test_avalia_atendimento_concluido_e_atualiza_a_reputacao(): void
    {
        $this->postJson('/api/avaliacoes', [
            'clienteId' => 'c1', 'agendamentoId' => 'ag1', 'estrelas' => 5, 'comentario' => 'Excelente',
        ])->assertCreated();

        $this->assertDatabaseHas('avaliacoes', [
            'agendamento_id' => 'ag1', 'barbeiro_id' => 'b1', 'cliente_id' => 'c1', 'estrelas' => 5,
        ]);

        // Média corrida: (4.0*10 + 5) / 11 = 4.09 → 4.1; contagem 10 → 11.
        $barbeiro = Barbeiro::find('b1');
        $this->assertEquals(11, $barbeiro->avaliacoes);
        $this->assertEquals(4.1, round($barbeiro->nota_media, 1));
    }

    public function test_primeira_avaliacao_substitui_as_cinco_estrelas_iniciais(): void
    {
        // Barbeiro novo: 5 estrelas de partida, nenhuma avaliação.
        Barbeiro::find('b1')->update(['nota_media' => 5, 'avaliacoes' => 0]);

        $this->postJson('/api/avaliacoes', ['clienteId' => 'c1', 'agendamentoId' => 'ag1', 'estrelas' => 3])->assertCreated();

        $barbeiro = Barbeiro::find('b1');
        $this->assertEquals(1, $barbeiro->avaliacoes);
        $this->assertEquals(3.0, round($barbeiro->nota_media, 1));
    }

    public function test_recusa_avaliar_atendimento_nao_concluido(): void
    {
        $this->postJson('/api/avaliacoes', [
            'clienteId' => 'c1', 'agendamentoId' => 'ag2', 'estrelas' => 4,
        ])->assertStatus(422)->assertJsonValidationErrorFor('agendamentoId');
    }

    public function test_recusa_avaliar_o_mesmo_atendimento_duas_vezes(): void
    {
        $this->postJson('/api/avaliacoes', ['clienteId' => 'c1', 'agendamentoId' => 'ag1', 'estrelas' => 5])
            ->assertCreated();

        $this->postJson('/api/avaliacoes', ['clienteId' => 'c1', 'agendamentoId' => 'ag1', 'estrelas' => 3])
            ->assertStatus(422)->assertJsonValidationErrorFor('agendamentoId');

        $this->assertDatabaseCount('avaliacoes', 1);
    }

    public function test_recusa_avaliar_atendimento_de_outro_cliente(): void
    {
        $this->postJson('/api/avaliacoes', ['clienteId' => 'c-outro', 'agendamentoId' => 'ag1', 'estrelas' => 5])
            ->assertStatus(422)->assertJsonValidationErrorFor('agendamentoId');
    }

    public function test_destaques_traz_so_5_estrelas_com_comentario(): void
    {
        Avaliacao::create(['id' => 'a5', 'cliente_id' => 'c1', 'agendamento_id' => 'ag1', 'barbeiro_id' => 'b1', 'estrelas' => 5, 'comentario' => 'Top demais']);
        Avaliacao::create(['id' => 'a4', 'cliente_id' => 'c1', 'agendamento_id' => 'ag2', 'barbeiro_id' => 'b1', 'estrelas' => 4, 'comentario' => 'Ok']);
        Avaliacao::create(['id' => 'a5sc', 'cliente_id' => 'c1', 'agendamento_id' => null, 'barbeiro_id' => 'b1', 'estrelas' => 5, 'comentario' => null]);

        $resposta = $this->getJson('/api/avaliacoes/destaques')->assertOk();

        $resposta->assertJsonFragment(['comentario' => 'Top demais', 'nome' => 'Thiago Prado', 'estrelas' => 5]);
        $resposta->assertJsonMissing(['comentario' => 'Ok']); // 4 estrelas fica de fora
        $this->assertCount(1, $resposta->json()); // 5★ sem comentário também fica de fora
    }

    public function test_lista_avaliacoes_do_cliente(): void
    {
        $this->postJson('/api/avaliacoes', ['clienteId' => 'c1', 'agendamentoId' => 'ag1', 'estrelas' => 5])
            ->assertCreated();

        $this->getJson('/api/avaliacoes?clienteId=c1')
            ->assertOk()
            ->assertJsonFragment(['agendamentoId' => 'ag1', 'estrelas' => 5, 'barbeiroId' => 'b1']);
    }
}
