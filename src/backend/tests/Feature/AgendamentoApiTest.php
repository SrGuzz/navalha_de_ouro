<?php

namespace Tests\Feature;

use App\Models\Agendamento;
use App\Models\Barbeiro;
use App\Models\Cliente;
use App\Models\Servico;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Tests\TestCase;

class AgendamentoApiTest extends TestCase
{
    use RefreshDatabase;

    protected function setUp(): void
    {
        parent::setUp();

        // Escala ampla de propósito: os casos abaixo testam conflito e ciclo de
        // vida, não expediente (isso fica no ExpedienteAgendamentoTest).
        Barbeiro::create([
            'id' => 'b1', 'barbearia_id' => 'x', 'nome' => 'Rafael Torres', 'iniciais' => 'RT',
            'cor' => '#C9A227', 'especialidades' => 'Degradê', 'nota_media' => 4.9, 'avaliacoes' => 10,
            'horario' => 'Ter–Sáb', 'ativo' => true,
            'dias_trabalho' => [0, 1, 2, 3, 4, 5, 6], 'inicio_min' => 480, 'fim_min' => 1200,
        ]);

        Servico::create([
            'id' => 's1', 'barbearia_id' => 'x', 'nome' => 'Corte', 'duracao_min' => 45,
            'preco' => 65, 'comissao_pct' => 45, 'tipo' => 'servico', 'ativo' => true, 'cobre_por_assinatura' => true,
        ]);

        Cliente::create([
            'id' => 'c1', 'barbearia_id' => 'x', 'nome' => 'Thiago Prado', 'telefone' => '(11) 90000-0000',
            'cliente_desde' => '2023-01-01', 'visitas' => 5, 'faltas' => 0, 'fidelidade_selos' => 3, 'creditos' => 0,
        ]);
    }

    public function test_lista_barbeiros_no_formato_do_frontend(): void
    {
        $this->getJson('/api/barbeiros')
            ->assertOk()
            ->assertJsonCount(1)
            ->assertJsonFragment(['id' => 'b1', 'notaMedia' => 4.9, 'especialidades' => 'Degradê']);
    }

    public function test_cria_agendamento(): void
    {
        $payload = [
            'clienteId' => 'c1', 'clienteNome' => 'Thiago Prado', 'servicoId' => 's1',
            'servicoNome' => 'Corte', 'barbeiroId' => 'b1', 'data' => '2026-07-07',
            'inicioMin' => 600, 'duracaoMin' => 45, 'status' => 'agendado',
        ];

        $this->postJson('/api/agendamentos', $payload)
            ->assertCreated()
            ->assertJsonFragment(['barbeiroId' => 'b1', 'inicioMin' => 600]);

        $this->assertDatabaseHas('agendamentos', ['barbeiro_id' => 'b1', 'inicio_min' => 600]);
    }

    public function test_bloqueia_horario_em_conflito(): void
    {
        Agendamento::create([
            'id' => 'ag1', 'barbearia_id' => 'x', 'barbeiro_id' => 'b1', 'servico_nome' => 'Corte',
            'data' => '2026-07-07', 'inicio_min' => 600, 'duracao_min' => 45, 'status' => 'agendado',
        ]);

        // 620 cai dentro de [600, 645) → conflito
        $this->postJson('/api/agendamentos', [
            'servicoNome' => 'Corte', 'barbeiroId' => 'b1', 'data' => '2026-07-07',
            'inicioMin' => 620, 'duracaoMin' => 30,
        ])->assertStatus(422)->assertJsonValidationErrorFor('inicioMin');
    }

    public function test_cancelamento_de_horario_pago_credita_o_cliente(): void
    {
        $ag = Agendamento::create([
            'id' => 'ag1', 'barbearia_id' => 'x', 'cliente_id' => 'c1', 'barbeiro_id' => 'b1',
            'servico_id' => 's1', 'servico_nome' => 'Corte', 'data' => '2026-07-07',
            'inicio_min' => 600, 'duracao_min' => 45, 'status' => 'confirmado', 'pago' => true,
        ]);

        $this->deleteJson("/api/agendamentos/{$ag->id}")->assertNoContent();

        // preço do serviço (65) volta como crédito
        $this->assertEquals(65.0, Cliente::find('c1')->creditos);
        $this->assertDatabaseMissing('agendamentos', ['id' => 'ag1']);
    }

    public function test_cancelar_preserva_o_agendamento_no_historico_e_credita(): void
    {
        $ag = Agendamento::create([
            'id' => 'ag1', 'barbearia_id' => 'x', 'cliente_id' => 'c1', 'barbeiro_id' => 'b1',
            'servico_id' => 's1', 'servico_nome' => 'Corte', 'data' => '2026-07-07',
            'inicio_min' => 600, 'duracao_min' => 45, 'status' => 'confirmado', 'pago' => true,
        ]);

        $this->patchJson("/api/agendamentos/{$ag->id}", ['status' => 'cancelado'])
            ->assertOk()
            ->assertJsonFragment(['status' => 'cancelado']);

        $this->assertDatabaseHas('agendamentos', ['id' => 'ag1', 'status' => 'cancelado']);
        $this->assertEquals(65.0, Cliente::find('c1')->creditos);

        // continua listado na agenda do dia — é isso que dá o controle
        $this->getJson('/api/agendamentos?data=2026-07-07')
            ->assertOk()
            ->assertJsonFragment(['id' => 'ag1', 'status' => 'cancelado']);
    }

    public function test_credito_de_cancelamento_nao_se_repete_em_patch_duplicado(): void
    {
        $ag = Agendamento::create([
            'id' => 'ag1', 'barbearia_id' => 'x', 'cliente_id' => 'c1', 'barbeiro_id' => 'b1',
            'servico_id' => 's1', 'servico_nome' => 'Corte', 'data' => '2026-07-07',
            'inicio_min' => 600, 'duracao_min' => 45, 'status' => 'confirmado', 'pago' => true,
        ]);

        $this->patchJson("/api/agendamentos/{$ag->id}", ['status' => 'cancelado'])->assertOk();
        $this->patchJson("/api/agendamentos/{$ag->id}", ['status' => 'cancelado'])->assertOk();

        $this->assertEquals(65.0, Cliente::find('c1')->creditos);
    }

    public function test_horario_cancelado_volta_a_ficar_disponivel(): void
    {
        Agendamento::create([
            'id' => 'ag1', 'barbearia_id' => 'x', 'barbeiro_id' => 'b1', 'servico_nome' => 'Corte',
            'data' => '2026-07-07', 'inicio_min' => 600, 'duracao_min' => 45, 'status' => 'cancelado',
        ]);

        $this->postJson('/api/agendamentos', [
            'servicoNome' => 'Corte', 'barbeiroId' => 'b1', 'data' => '2026-07-07',
            'inicioMin' => 600, 'duracaoMin' => 45,
        ])->assertCreated();
    }

    public function test_concluir_conta_a_visita_uma_unica_vez(): void
    {
        $ag = Agendamento::create([
            'id' => 'ag1', 'barbearia_id' => 'x', 'cliente_id' => 'c1', 'barbeiro_id' => 'b1',
            'servico_id' => 's1', 'servico_nome' => 'Corte', 'data' => '2026-07-07',
            'inicio_min' => 600, 'duracao_min' => 45, 'status' => 'andamento',
        ]);

        $this->patchJson("/api/agendamentos/{$ag->id}", ['status' => 'concluido'])->assertOk();
        $this->patchJson("/api/agendamentos/{$ag->id}", ['status' => 'concluido'])->assertOk();

        $cliente = Cliente::find('c1');
        $this->assertEquals(6, $cliente->visitas);          // partiu de 5
        $this->assertEquals(4, $cliente->fidelidade_selos); // partiu de 3
    }
}
