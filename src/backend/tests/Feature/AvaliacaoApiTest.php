<?php

namespace Tests\Feature;

use App\Models\Agendamento;
use App\Models\Avaliacao;
use App\Models\Barbeiro;
use App\Models\Cliente;
use App\Support\CurrentTenant;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Laravel\Sanctum\Sanctum;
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
        Sanctum::actingAs(Cliente::findOrFail('c1'));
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
        Sanctum::actingAs(Cliente::findOrFail('c1'));
        // Barbeiro novo: 5 estrelas de partida, nenhuma avaliação.
        Barbeiro::find('b1')->update(['nota_media' => 5, 'avaliacoes' => 0]);

        $this->postJson('/api/avaliacoes', ['clienteId' => 'c1', 'agendamentoId' => 'ag1', 'estrelas' => 3])->assertCreated();

        $barbeiro = Barbeiro::find('b1');
        $this->assertEquals(1, $barbeiro->avaliacoes);
        $this->assertEquals(3.0, round($barbeiro->nota_media, 1));
    }

    public function test_recusa_avaliar_atendimento_nao_concluido(): void
    {
        Sanctum::actingAs(Cliente::findOrFail('c1'));
        $this->postJson('/api/avaliacoes', [
            'clienteId' => 'c1', 'agendamentoId' => 'ag2', 'estrelas' => 4,
        ])->assertStatus(422)->assertJsonValidationErrorFor('agendamentoId');
    }

    public function test_recusa_avaliar_o_mesmo_atendimento_duas_vezes(): void
    {
        Sanctum::actingAs(Cliente::findOrFail('c1'));
        $this->postJson('/api/avaliacoes', ['clienteId' => 'c1', 'agendamentoId' => 'ag1', 'estrelas' => 5])
            ->assertCreated();

        $this->postJson('/api/avaliacoes', ['clienteId' => 'c1', 'agendamentoId' => 'ag1', 'estrelas' => 3])
            ->assertStatus(422)->assertJsonValidationErrorFor('agendamentoId');

        $this->assertDatabaseCount('avaliacoes', 1);
        $this->assertEquals(11, Barbeiro::findOrFail('b1')->avaliacoes);
        $this->assertEquals(4.1, Barbeiro::findOrFail('b1')->nota_media);
    }

    public function test_recusa_avaliar_atendimento_de_outro_cliente(): void
    {
        Sanctum::actingAs($this->garantirCliente('c-outro'));
        $this->postJson('/api/avaliacoes', ['clienteId' => 'c1', 'agendamentoId' => 'ag1', 'estrelas' => 5])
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
        Sanctum::actingAs(Cliente::findOrFail('c1'));
        $this->postJson('/api/avaliacoes', ['clienteId' => 'c1', 'agendamentoId' => 'ag1', 'estrelas' => 5])
            ->assertCreated();

        $this->getJson('/api/avaliacoes?clienteId=c1')
            ->assertOk()
            ->assertJsonFragment(['agendamentoId' => 'ag1', 'estrelas' => 5, 'barbeiroId' => 'b1']);
    }

    public function test_anonimo_nao_pode_listar_nem_avaliar(): void
    {
        $this->getJson('/api/avaliacoes?clienteId=c1')->assertUnauthorized();
        $this->postJson('/api/avaliacoes', ['clienteId' => 'c1', 'agendamentoId' => 'ag1', 'estrelas' => 5])->assertUnauthorized();
        $this->assertDatabaseCount('avaliacoes', 0);
    }

    public function test_funcionario_nao_pode_listar_nem_avaliar_como_cliente(): void
    {
        $this->atuarComoDono();
        $this->getJson('/api/avaliacoes?clienteId=c1')->assertForbidden();
        $this->postJson('/api/avaliacoes', ['clienteId' => 'c1', 'agendamentoId' => 'ag1', 'estrelas' => 5])->assertForbidden();
        $this->assertDatabaseCount('avaliacoes', 0);
    }

    public function test_autoria_e_listagem_vem_da_sessao_ignorando_id_adulterado(): void
    {
        $this->garantirCliente('c2');
        Avaliacao::create(['id' => 'outro', 'cliente_id' => 'c2', 'estrelas' => 1, 'comentario' => 'Privado']);
        Sanctum::actingAs(Cliente::findOrFail('c1'));
        $this->postJson('/api/avaliacoes', ['clienteId' => 'c2', 'agendamentoId' => 'ag1', 'estrelas' => 5])->assertCreated();
        $this->assertDatabaseHas('avaliacoes', ['agendamento_id' => 'ag1', 'cliente_id' => 'c1']);
        $this->getJson('/api/avaliacoes?clienteId=c2')->assertOk()->assertJsonCount(1)->assertJsonPath('0.agendamentoId', 'ag1')->assertJsonMissing(['comentario' => 'Privado']);
        $this->getJson('/api/avaliacoes')->assertOk()->assertJsonCount(1);
    }

    public function test_token_e_agendamento_de_outro_tenant_nao_dao_acesso(): void
    {
        $outroTenant = $this->criarTenant('outro-tenant', 'outro');
        [$outroCliente, $outroAgendamento, $token] = app(CurrentTenant::class)->run($outroTenant, function () {
            $cliente = $this->garantirCliente('c-externo');
            $barbeiro = $this->garantirBarbeiro('b-externo');
            $agendamento = Agendamento::create(['id' => 'ag-externo', 'cliente_id' => $cliente->id, 'barbeiro_id' => $barbeiro->id, 'servico_nome' => 'Corte', 'data' => '2026-07-07', 'inicio_min' => 600, 'duracao_min' => 45, 'status' => 'concluido']);
            Avaliacao::create(['cliente_id' => $cliente->id, 'estrelas' => 5, 'comentario' => 'Outro tenant']);

            return [$cliente, $agendamento, $cliente->createToken('teste')->plainTextToken];
        });
        $this->withToken($token)->getJson('/api/avaliacoes?clienteId=c1')->assertUnauthorized();
        $this->withToken($token)->postJson('/api/avaliacoes', ['clienteId' => 'c1', 'agendamentoId' => 'ag1', 'estrelas' => 5])->assertUnauthorized();
        Sanctum::actingAs(Cliente::findOrFail('c1'));
        $this->postJson('/api/avaliacoes', ['clienteId' => $outroCliente->id, 'agendamentoId' => $outroAgendamento->id, 'estrelas' => 5])->assertUnprocessable()->assertJsonValidationErrorFor('agendamentoId');
        $this->getJson('/api/avaliacoes/destaques')->assertOk()->assertJsonMissing(['comentario' => 'Outro tenant']);
        $this->assertDatabaseMissing('avaliacoes', ['agendamento_id' => 'ag1']);
    }

    public function test_reputacao_e_avaliacao_so_persistem_juntas(): void
    {
        Sanctum::actingAs(Cliente::findOrFail('c1'));
        $dispatcher = Barbeiro::getEventDispatcher();
        Barbeiro::setEventDispatcher(clone $dispatcher);
        Barbeiro::updating(function () {
            throw new \RuntimeException('Falha simulada na reputacao');
        });
        try {
            $this->postJson('/api/avaliacoes', ['clienteId' => 'c1', 'agendamentoId' => 'ag1', 'estrelas' => 5])->assertStatus(500);
        } finally {
            Barbeiro::setEventDispatcher($dispatcher);
        }
        $this->assertDatabaseCount('avaliacoes', 0);
        $this->assertEquals(10, Barbeiro::findOrFail('b1')->avaliacoes);
    }

    public function test_token_real_do_cliente_avalia_sem_cliente_id(): void
    {
        $token = Cliente::findOrFail('c1')->createToken('avaliacoes')->plainTextToken;
        $this->withToken($token)->postJson('/api/avaliacoes', ['agendamentoId' => 'ag1', 'estrelas' => 4])
            ->assertCreated();
        $this->withToken($token)->getJson('/api/avaliacoes')->assertOk()->assertJsonCount(1)
            ->assertJsonPath('0.agendamentoId', 'ag1');
        $this->assertDatabaseHas('avaliacoes', ['agendamento_id' => 'ag1', 'cliente_id' => 'c1']);
    }

    public function test_destaques_publicos_preservam_limite_ordem_e_campos(): void
    {
        for ($i = 1; $i <= 7; $i++) {
            $avaliacao = Avaliacao::create(['id' => 'destaque-'.$i, 'cliente_id' => 'c1', 'estrelas' => 5, 'comentario' => 'Comentario '.$i]);
            $avaliacao->forceFill(['created_at' => '2026-07-0'.$i.' 12:00:00'])->save();
        }
        $outroTenant = $this->criarTenant('outro-tenant', 'outro');
        app(CurrentTenant::class)->run($outroTenant, function () {
            $cliente = $this->garantirCliente('c-externo');
            Avaliacao::create(['cliente_id' => $cliente->id, 'estrelas' => 5, 'comentario' => 'Outro tenant']);
        });
        $resposta = $this->getJson('/api/avaliacoes/destaques')->assertOk()->assertJsonCount(5)
            ->assertJsonPath('0.id', 'destaque-7')->assertJsonPath('4.id', 'destaque-3')
            ->assertJsonMissing(['comentario' => 'Outro tenant']);
        $this->assertSame(['id', 'nome', 'estrelas', 'comentario'], array_keys($resposta->json('0')));
    }
}
