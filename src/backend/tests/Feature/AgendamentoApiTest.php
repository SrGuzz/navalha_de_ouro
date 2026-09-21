<?php

namespace Tests\Feature;

use App\Models\Agendamento;
use App\Models\Barbeiro;
use App\Models\Cliente;
use App\Models\Servico;
use App\Models\TenantAuditLog;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Carbon;
use Laravel\Sanctum\Sanctum;
use Tests\TestCase;

class AgendamentoApiTest extends TestCase
{
    use RefreshDatabase;

    protected function setUp(): void
    {
        parent::setUp();

        // Painel exige funcionário autenticado; casos "cliente" sobrescrevem com
        // Sanctum::actingAs($cliente) no próprio teste.
        $this->atuarComoDono();

        // Congela o "hoje" antes das datas fixas de 2026-07 usadas nos casos, para
        // que continuem valendo como futuro depois que a regra de data passada
        // passou a valer. O framework desfaz o travel ao fim de cada teste.
        $this->travelTo(Carbon::parse('2026-07-01 09:00', config('tenant.timezone')));

        // Escala ampla de propósito: os casos abaixo testam conflito e ciclo de
        // vida, não expediente (isso fica no ExpedienteAgendamentoTest).
        Barbeiro::create([
            'id' => 'b1', 'tenant_id' => 'x', 'nome' => 'Rafael Torres', 'iniciais' => 'RT',
            'cor' => '#C9A227', 'especialidades' => 'Degradê', 'nota_media' => 4.9, 'avaliacoes' => 10,
            'horario' => 'Ter–Sáb', 'ativo' => true,
            'dias_trabalho' => [0, 1, 2, 3, 4, 5, 6], 'inicio_min' => 480, 'fim_min' => 1200,
        ]);

        Servico::create([
            'id' => 's1', 'tenant_id' => 'x', 'nome' => 'Corte', 'duracao_min' => 45,
            'preco' => 65, 'comissao_pct' => 45, 'tipo' => 'servico', 'ativo' => true, 'cobre_por_assinatura' => true,
        ]);

        Cliente::create([
            'id' => 'c1', 'tenant_id' => 'x', 'nome' => 'Thiago Prado', 'telefone' => '(11) 90000-0000',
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

    public function test_recusa_agendamento_em_data_passada(): void
    {
        $ontem = Carbon::now(config('tenant.timezone'))->subDay()->toDateString();

        $this->postJson('/api/agendamentos', [
            'clienteId' => 'c1', 'clienteNome' => 'Thiago Prado', 'servicoId' => 's1',
            'servicoNome' => 'Corte', 'barbeiroId' => 'b1', 'data' => $ontem,
            'inicioMin' => 600, 'duracaoMin' => 45,
        ])
            ->assertStatus(422)
            ->assertJsonValidationErrorFor('data');

        $this->assertDatabaseCount('agendamentos', 0);
    }

    public function test_recusa_horario_de_hoje_que_ja_passou(): void
    {
        // "Agora" é 2026-07-01 09:00 (setUp). 08:00 de hoje já passou.
        $this->postJson('/api/agendamentos', [
            'servicoNome' => 'Corte', 'barbeiroId' => 'b1',
            'data' => Carbon::now(config('tenant.timezone'))->toDateString(),
            'inicioMin' => 480, 'duracaoMin' => 45,
        ])
            ->assertStatus(422)
            ->assertJsonValidationErrorFor('inicioMin');

        $this->assertDatabaseCount('agendamentos', 0);
    }

    public function test_aceita_horario_de_hoje_ainda_por_vir(): void
    {
        // 10:00 de hoje ainda não chegou (agora são 09:00).
        $this->postJson('/api/agendamentos', [
            'servicoNome' => 'Corte', 'barbeiroId' => 'b1',
            'data' => Carbon::now(config('tenant.timezone'))->toDateString(),
            'inicioMin' => 600, 'duracaoMin' => 45,
        ])->assertCreated();
    }

    public function test_remarcar_para_data_passada_e_recusado(): void
    {
        $ag = Agendamento::create([
            'id' => 'ag1', 'tenant_id' => 'x', 'barbeiro_id' => 'b1', 'servico_nome' => 'Corte',
            'data' => Carbon::now(config('tenant.timezone'))->addDay()->toDateString(),
            'inicio_min' => 600, 'duracao_min' => 45, 'status' => 'confirmado',
        ]);

        $ontem = Carbon::now(config('tenant.timezone'))->subDay()->toDateString();

        $this->patchJson("/api/agendamentos/{$ag->id}", ['data' => $ontem])
            ->assertStatus(422)
            ->assertJsonValidationErrorFor('data');
    }

    public function test_reagendamento_atualiza_o_mesmo_registro_e_mantem_historico_interno(): void
    {
        $ag = Agendamento::create([
            'id' => 'ag1', 'tenant_id' => 'x', 'cliente_id' => 'c1',
            'barbeiro_id' => 'b1', 'servico_id' => 's1', 'servico_nome' => 'Corte',
            'data' => '2026-07-07', 'inicio_min' => 600, 'duracao_min' => 45,
            'status' => 'confirmado', 'pago' => true, 'forma_pagamento' => 'pix',
        ]);

        $this->patchJson("/api/agendamentos/{$ag->id}", [
            'data' => '2026-07-08',
            'inicioMin' => 660,
            'duracaoMin' => 45,
        ])
            ->assertOk()
            ->assertJsonFragment([
                'id' => 'ag1',
                'data' => '2026-07-08',
                'inicioMin' => 660,
                'pago' => true,
                'formaPagamento' => 'pix',
            ]);

        $this->assertDatabaseCount('agendamentos', 1);
        $this->assertDatabaseHas('agendamentos', [
            'id' => 'ag1',
            'data' => '2026-07-08',
            'inicio_min' => 660,
            'pago' => true,
            'forma_pagamento' => 'pix',
        ]);

        $log = TenantAuditLog::where('action', 'appointment_rescheduled')
            ->where('target_id', 'ag1')
            ->sole();

        $this->assertSame(
            ['data' => '2026-07-07', 'inicioMin' => 600, 'duracaoMin' => 45],
            $log->metadata['from'],
        );
        $this->assertSame(
            ['data' => '2026-07-08', 'inicioMin' => 660, 'duracaoMin' => 45],
            $log->metadata['to'],
        );

        $this->getJson('/api/agendamentos/ag1/reagendamentos')
            ->assertOk()
            ->assertJsonCount(1)
            ->assertJsonPath('0.from.data', '2026-07-07')
            ->assertJsonPath('0.to.data', '2026-07-08')
            ->assertJsonPath('0.to.inicioMin', 660);

        // O cliente pode reagendar, mas a trilha detalhada é controle interno.
        Sanctum::actingAs(Cliente::findOrFail('c1'));
        $this->getJson('/api/agendamentos/ag1/reagendamentos')->assertForbidden();
    }

    public function test_bloqueia_horario_em_conflito(): void
    {
        Agendamento::create([
            'id' => 'ag1', 'tenant_id' => 'x', 'barbeiro_id' => 'b1', 'servico_nome' => 'Corte',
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
            'id' => 'ag1', 'tenant_id' => 'x', 'cliente_id' => 'c1', 'barbeiro_id' => 'b1',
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
            'id' => 'ag1', 'tenant_id' => 'x', 'cliente_id' => 'c1', 'barbeiro_id' => 'b1',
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
            'id' => 'ag1', 'tenant_id' => 'x', 'cliente_id' => 'c1', 'barbeiro_id' => 'b1',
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
            'id' => 'ag1', 'tenant_id' => 'x', 'barbeiro_id' => 'b1', 'servico_nome' => 'Corte',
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
            'id' => 'ag1', 'tenant_id' => 'x', 'cliente_id' => 'c1', 'barbeiro_id' => 'b1',
            'servico_id' => 's1', 'servico_nome' => 'Corte', 'data' => '2026-07-07',
            'inicio_min' => 600, 'duracao_min' => 45, 'status' => 'andamento',
        ]);

        $this->patchJson("/api/agendamentos/{$ag->id}", ['status' => 'concluido'])->assertOk();
        $this->patchJson("/api/agendamentos/{$ag->id}", ['status' => 'concluido'])->assertOk();

        $cliente = Cliente::find('c1');
        $this->assertEquals(6, $cliente->visitas);          // partiu de 5
        $this->assertEquals(4, $cliente->fidelidade_selos); // partiu de 3
    }

    public function test_cliente_autenticado_sem_telefone_nao_agenda(): void
    {
        $semTelefone = Cliente::create([
            'id' => 'cg', 'tenant_id' => 'x', 'nome' => 'Google User', 'email' => 'g@x.com',
            'telefone' => null, 'cliente_desde' => '2026-06-01', 'visitas' => 0, 'faltas' => 0,
            'fidelidade_selos' => 0, 'creditos' => 0,
        ]);
        Sanctum::actingAs($semTelefone, ['*']);

        $this->postJson('/api/agendamentos', [
            'clienteId' => 'cg', 'servicoNome' => 'Corte', 'barbeiroId' => 'b1',
            'data' => '2026-07-07', 'inicioMin' => 600, 'duracaoMin' => 45,
        ])
            ->assertStatus(422)
            ->assertJsonValidationErrorFor('telefone');

        $this->assertDatabaseCount('agendamentos', 0);
    }

    public function test_cliente_autenticado_com_telefone_agenda(): void
    {
        // c1 (setUp) tem telefone.
        Sanctum::actingAs(Cliente::find('c1'), ['*']);

        $this->postJson('/api/agendamentos', [
            'clienteId' => 'c1', 'servicoNome' => 'Corte', 'barbeiroId' => 'b1',
            'data' => '2026-07-07', 'inicioMin' => 600, 'duracaoMin' => 45,
        ])->assertCreated();
    }

    public function test_admin_ou_walkin_agenda_sem_telefone(): void
    {
        // Sem token de cliente (admin/recepção): agendar para cliente sem
        // telefone continua permitido (encaixe/walk-in).
        Cliente::create([
            'id' => 'cg', 'tenant_id' => 'x', 'nome' => 'Sem Telefone', 'telefone' => null,
            'cliente_desde' => '2026-06-01', 'visitas' => 0, 'faltas' => 0,
            'fidelidade_selos' => 0, 'creditos' => 0,
        ]);

        $this->postJson('/api/agendamentos', [
            'clienteId' => 'cg', 'servicoNome' => 'Corte', 'barbeiroId' => 'b1',
            'data' => '2026-07-07', 'inicioMin' => 600, 'duracaoMin' => 45,
        ])->assertCreated();
    }
}
