<?php

namespace Tests\Feature;

use App\Models\Agendamento;
use App\Models\Assinatura;
use App\Models\Cliente;
use App\Models\Plano;
use App\Models\Servico;
use App\Models\TenantAuditLog;
use App\Support\Memberships\MembershipEntitlementService;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Str;
use Laravel\Sanctum\Sanctum;
use Tests\TestCase;

/**
 * Brechas fechadas antes do uso do plano entre unidades: o cliente não declara
 * pagamento/status pela API, remarcar e reabrir revalidam horário e saldo do
 * plano dentro da transação, excluir é da gestão e não apaga uso consumido, e
 * eventos atrasados do Asaas não reativam assinatura cancelada ou estornada.
 */
class BlindagemAgendaPlanoTest extends TestCase
{
    use RefreshDatabase;

    private Cliente $cliente;

    private Servico $corte;

    private Assinatura $assinatura;

    protected function setUp(): void
    {
        parent::setUp();
        $this->travelTo(Carbon::parse('2026-09-20 09:00:00', config('tenant.timezone')));

        $this->garantirBarbeiro();
        $this->cliente = Cliente::factory()->create(['telefone' => '(11) 98888-0000', 'creditos' => 0]);
        $this->corte = Servico::create([
            'id' => (string) Str::ulid(), 'nome' => 'Corte', 'duracao_min' => 30, 'preco' => 50,
            'comissao_pct' => 40, 'tipo' => 'servico', 'ativo' => true, 'cobre_por_assinatura' => true,
        ]);

        $plano = Plano::create(['nome' => 'Plano Clube', 'preco_mensal' => 99, 'ciclo' => 'mensal']);
        $plano->itens()->create(['servico_id' => $this->corte->id, 'servico_nome' => 'Corte', 'quantidade' => 1]);

        $this->assinatura = Assinatura::create([
            'cliente_id' => $this->cliente->id, 'plano_id' => $plano->id, 'status' => 'ativo',
            'billing_cycle' => 'mensal', 'uso_ciclo_label' => '0/1', 'proxima_cobranca' => '15/10',
            'provider' => 'asaas', 'provider_subscription_id' => 'sub_blind_1',
            'ciclo_pago_em' => '2026-09-15', 'ciclo_pagamento_id' => 'pay_ciclo',
        ]);
        DB::table('assinaturas')->where('id', $this->assinatura->id)->update(['created_at' => '2026-08-15 10:00:00']);
        $this->assinatura->refresh();
    }

    private function agendamento(array $attrs = []): Agendamento
    {
        return Agendamento::create(array_merge([
            'id' => (string) Str::ulid(), 'cliente_id' => $this->cliente->id, 'cliente_nome' => $this->cliente->nome,
            'barbeiro_id' => 'b1', 'servico_id' => $this->corte->id, 'servico_nome' => 'Corte',
            'data' => '2026-09-25', 'inicio_min' => 600, 'duracao_min' => 30, 'status' => 'agendado',
            'pago' => false, 'assinante' => false, 'forma_pagamento' => 'local',
        ], $attrs));
    }

    private function pelaPlano(array $attrs = []): Agendamento
    {
        return $this->agendamento(array_merge(['assinante' => true, 'forma_pagamento' => 'plano', 'status' => 'confirmado'], $attrs));
    }

    // ----- O cliente não declara pagamento nem status ------------------------

    public function test_cliente_nao_marca_o_proprio_horario_como_pago_nem_troca_a_forma(): void
    {
        $ag = $this->pelaPlano();
        Sanctum::actingAs($this->cliente, ['*']);

        $this->patchJson("/api/agendamentos/{$ag->id}", ['pago' => true, 'formaPagamento' => 'local'])->assertOk();

        $ag->refresh();
        $this->assertFalse((bool) $ag->pago);
        $this->assertSame('plano', $ag->forma_pagamento);
        $this->assertSame(1, app(MembershipEntitlementService::class)->forService($this->cliente, $this->corte->id, '2026-09-26')['used']);
    }

    public function test_cliente_nao_conclui_nem_marca_falta_no_proprio_horario(): void
    {
        $ag = $this->agendamento();
        $visitas = $this->cliente->fresh()->visitas;
        Sanctum::actingAs($this->cliente, ['*']);

        foreach (['concluido', 'noshow', 'confirmado', 'andamento'] as $status) {
            $this->patchJson("/api/agendamentos/{$ag->id}", ['status' => $status])
                ->assertUnprocessable()->assertJsonValidationErrorFor('status');
        }
        $this->assertSame($visitas, $this->cliente->fresh()->visitas);
        $this->assertSame('agendado', $ag->fresh()->status);
    }

    public function test_status_enviado_pelo_cliente_na_criacao_e_ignorado(): void
    {
        Sanctum::actingAs($this->cliente, ['*']);

        $this->postJson('/api/agendamentos', [
            'servicoId' => $this->corte->id, 'servicoNome' => 'Corte', 'barbeiroId' => 'b1',
            'data' => '2026-09-25', 'inicioMin' => 660, 'duracaoMin' => 30, 'status' => 'concluido',
        ])->assertCreated()->assertJsonPath('status', 'agendado');
    }

    public function test_cliente_nao_cancela_horario_ja_concluido_nem_que_ja_comecou(): void
    {
        // Sem prazo de cancelamento: a recusa vem só de o horário já ter começado.
        $this->tenant->update(['cancellation_limit_hours' => 0]);
        $concluido = $this->agendamento(['status' => 'concluido', 'data' => '2026-09-18', 'pago' => true]);
        $agora = $this->agendamento(['data' => '2026-09-20', 'inicio_min' => 8 * 60 + 30]);
        Sanctum::actingAs($this->cliente, ['*']);

        $this->patchJson("/api/agendamentos/{$concluido->id}", ['status' => 'cancelado'])->assertUnprocessable();
        $this->patchJson("/api/agendamentos/{$agora->id}", ['status' => 'cancelado'])->assertUnprocessable();

        $this->assertSame('concluido', $concluido->fresh()->status);
        $this->assertSame('agendado', $agora->fresh()->status);
        $this->assertEquals(0, $this->cliente->fresh()->creditos);
    }

    public function test_cliente_ainda_cancela_e_remarca_horario_em_aberto(): void
    {
        $ag = $this->agendamento();
        Sanctum::actingAs($this->cliente, ['*']);

        $this->patchJson("/api/agendamentos/{$ag->id}", ['data' => '2026-09-26', 'inicioMin' => 660])->assertOk();
        $this->patchJson("/api/agendamentos/{$ag->id}", ['status' => 'cancelado'])->assertOk()->assertJsonPath('status', 'cancelado');
    }

    // ----- Remarcar e reabrir revalidam horário e plano ----------------------

    public function test_remarcar_dentro_do_ciclo_nao_conta_o_proprio_horario(): void
    {
        $ag = $this->pelaPlano();
        $this->atuarComoDono();

        $this->patchJson("/api/agendamentos/{$ag->id}", ['data' => '2026-09-29'])->assertOk(); // terça
    }

    public function test_remarcar_para_ciclo_sem_saldo_e_recusado(): void
    {
        $this->pelaPlano(['data' => '2026-10-20', 'status' => 'concluido']); // usa o ciclo de 15/10
        $ag = $this->pelaPlano();
        $this->atuarComoDono();

        $this->patchJson("/api/agendamentos/{$ag->id}", ['data' => '2026-10-22'])
            ->assertUnprocessable()->assertJsonValidationErrorFor('formaPagamento');
        $this->assertSame('2026-09-25', $ag->fresh()->data->toDateString());
    }

    public function test_reabrir_cancelado_do_plano_sem_saldo_e_recusado(): void
    {
        $cancelado = $this->pelaPlano(['status' => 'cancelado']);
        $this->pelaPlano(['data' => '2026-09-27', 'inicio_min' => 700]); // gastou o único uso do ciclo
        $this->atuarComoDono();

        $this->patchJson("/api/agendamentos/{$cancelado->id}", ['status' => 'confirmado'])
            ->assertUnprocessable()->assertJsonValidationErrorFor('formaPagamento');
        $this->assertSame('cancelado', $cancelado->fresh()->status);
    }

    public function test_reabrir_cancelado_num_horario_ja_ocupado_e_recusado(): void
    {
        $cancelado = $this->agendamento(['status' => 'cancelado']);
        $this->agendamento(['cliente_id' => null, 'cliente_nome' => 'Outro']); // mesmo horário, agora ocupado
        $this->atuarComoDono();

        $this->patchJson("/api/agendamentos/{$cancelado->id}", ['status' => 'agendado'])
            ->assertUnprocessable()->assertJsonValidationErrorFor('inicioMin');
    }

    // ----- Excluir é da gestão e não apaga uso do plano ----------------------

    public function test_barbeiro_e_recepcao_nao_excluem_agendamento(): void
    {
        $ag = $this->agendamento();

        foreach (['barbeiro', 'recepcao'] as $perfil) {
            $this->atuarComo($perfil);
            $this->deleteJson("/api/agendamentos/{$ag->id}")->assertForbidden();
        }
        $this->assertNotNull($ag->fresh());
    }

    public function test_dono_nao_exclui_atendimento_feito_pelo_plano_e_a_exclusao_fica_registrada(): void
    {
        $usado = $this->pelaPlano(['status' => 'concluido', 'data' => '2026-09-16']);
        $comum = $this->agendamento();
        $this->atuarComoDono();

        $this->deleteJson("/api/agendamentos/{$usado->id}")->assertUnprocessable();
        $this->assertNotNull($usado->fresh());

        $this->deleteJson("/api/agendamentos/{$comum->id}")->assertNoContent();
        $log = TenantAuditLog::where('action', 'appointment_deleted')->where('target_id', $comum->id)->first();
        $this->assertNotNull($log);
        $this->assertSame('2026-09-25', $log->metadata['data']);
    }

    // ----- Assinatura cancelada e estorno ------------------------------------

    public function test_cancelada_vale_ate_o_fim_do_periodo_pago(): void
    {
        $this->assinatura->update(['status' => 'cancelado', 'canceled_at' => now()]);
        $svc = app(MembershipEntitlementService::class);

        $this->assertTrue($svc->forService($this->cliente, $this->corte->id, '2026-10-10')['canUse']);
        $depois = $svc->forService($this->cliente, $this->corte->id, '2026-10-16');
        $this->assertFalse($depois['canUse']);
        $this->assertStringContainsString('cancelada', $depois['message']);

        // Passado o período pago, a cancelada deixa de contar como assinatura.
        $this->travelTo(Carbon::parse('2026-10-16 09:00:00', config('tenant.timezone')));
        $this->assertFalse($svc->forService($this->cliente, $this->corte->id, '2026-10-17')['isSubscriber']);
    }

    private function webhook(string $id, string $evento, string $pagamento, array $extra = []): void
    {
        config()->set('payments.asaas.webhook_token', 'webhook-key');
        $this->postJson('/api/webhooks/payments/asaas', [
            'id' => $id, 'event' => $evento,
            'payment' => array_merge(['id' => $pagamento, 'status' => 'CONFIRMED', 'subscription' => 'sub_blind_1', 'value' => 99], $extra),
        ], ['asaas-access-token' => 'webhook-key'])->assertOk();
    }

    public function test_pagamento_atrasado_nao_reativa_assinatura_cancelada(): void
    {
        $this->assinatura->update(['status' => 'cancelado', 'canceled_at' => now()]);

        $this->webhook('evt_r1', 'PAYMENT_RECEIVED', 'pay_ciclo', ['status' => 'RECEIVED', 'paymentDate' => '2026-10-15']);
        $this->webhook('evt_o1', 'PAYMENT_OVERDUE', 'pay_novo', ['status' => 'OVERDUE']);

        $a = $this->assinatura->fresh();
        $this->assertSame('cancelado', $a->status);
        $this->assertSame('2026-09-15', $a->ciclo_pago_em->toDateString());
    }

    public function test_estorno_da_cobranca_do_ciclo_suspende_o_plano_ate_nova_cobranca_paga(): void
    {
        $this->webhook('evt_c1', 'PAYMENT_CONFIRMED', 'pay_ciclo', ['confirmedDate' => '2026-09-15']);
        $this->webhook('evt_e1', 'PAYMENT_REFUNDED', 'pay_ciclo', ['status' => 'REFUNDED']);

        $this->assertSame('inadimplente', $this->assinatura->fresh()->status);
        $this->assertFalse(app(MembershipEntitlementService::class)->forService($this->cliente, $this->corte->id, '2026-09-25')['canUse']);
        $this->assertTrue(TenantAuditLog::where('action', 'membership_cycle_refunded')->exists());

        // A liquidação atrasada da mesma cobrança estornada não reativa.
        $this->webhook('evt_r2', 'PAYMENT_RECEIVED', 'pay_ciclo', ['status' => 'RECEIVED', 'paymentDate' => '2026-10-15']);
        $this->assertSame('inadimplente', $this->assinatura->fresh()->status);

        // Uma nova cobrança paga reativa e abre o ciclo.
        $this->webhook('evt_c2', 'PAYMENT_CONFIRMED', 'pay_novo', ['confirmedDate' => '2026-09-22']);
        $a = $this->assinatura->fresh();
        $this->assertSame('ativo', $a->status);
        $this->assertSame('2026-09-22', $a->ciclo_pago_em->toDateString());
    }

    public function test_estorno_depois_de_cancelar_tira_o_periodo_pago(): void
    {
        $this->assinatura->update(['status' => 'cancelado', 'canceled_at' => now()]);
        $svc = app(MembershipEntitlementService::class);
        $this->assertTrue($svc->forService($this->cliente, $this->corte->id, '2026-09-25')['canUse']);

        $this->webhook('evt_e4', 'PAYMENT_REFUNDED', 'pay_ciclo', ['status' => 'REFUNDED']);

        $this->assertSame('cancelado', $this->assinatura->fresh()->status);
        $this->assertFalse($svc->forService($this->cliente, $this->corte->id, '2026-09-25')['canUse']);
    }

    public function test_estornada_e_depois_cancelada_nao_volta_a_valer(): void
    {
        $this->webhook('evt_e5', 'PAYMENT_REFUNDED', 'pay_ciclo', ['status' => 'REFUNDED']);
        $this->assertSame('inadimplente', $this->assinatura->fresh()->status);

        $this->assinatura->fresh()->update(['status' => 'cancelado', 'canceled_at' => now()]);

        $this->assertFalse(app(MembershipEntitlementService::class)->forService($this->cliente, $this->corte->id, '2026-09-25')['canUse']);
    }

    public function test_trocar_o_ciclo_e_cancelar_nao_estende_o_periodo_pago(): void
    {
        // Pago em 16/09 no mensal; depois o ciclo vira anual e a assinatura é cancelada.
        $this->webhook('evt_c9', 'PAYMENT_CONFIRMED', 'pay_ciclo2', ['confirmedDate' => '2026-09-16']);
        $this->assertSame('2026-10-16', $this->assinatura->fresh()->ciclo_pago_ate->toDateString());
        $this->assinatura->fresh()->update(['billing_cycle' => 'anual', 'status' => 'cancelado', 'canceled_at' => now()]);

        $svc = app(MembershipEntitlementService::class);
        $this->assertTrue($svc->forService($this->cliente, $this->corte->id, '2026-10-10')['canUse']);
        $this->assertFalse($svc->forService($this->cliente, $this->corte->id, '2026-11-10')['canUse']);
    }

    public function test_liquidacao_atrasada_de_cobranca_antiga_nao_tira_a_inadimplencia(): void
    {
        $this->webhook('evt_o9', 'PAYMENT_OVERDUE', 'pay_novo', ['status' => 'OVERDUE']);
        $this->assertSame('inadimplente', $this->assinatura->fresh()->status);

        // RECEIVED (liquidação do cartão) da cobrança do ciclo anterior.
        $this->webhook('evt_r9', 'PAYMENT_RECEIVED', 'pay_antiga', ['status' => 'RECEIVED', 'paymentDate' => '2026-08-15']);

        $this->assertSame('inadimplente', $this->assinatura->fresh()->status);
    }

    public function test_confirmacao_que_chega_depois_do_cancelamento_abre_o_periodo_pago(): void
    {
        $this->assinatura->update(['status' => 'cancelado', 'canceled_at' => now(), 'ciclo_pago_em' => null, 'ciclo_pagamento_id' => null]);

        $this->webhook('evt_c10', 'PAYMENT_CONFIRMED', 'pay_primeira', ['confirmedDate' => '2026-09-20']);

        $a = $this->assinatura->fresh();
        $this->assertSame('cancelado', $a->status);
        $this->assertSame('2026-09-20', $a->ciclo_pago_em->toDateString());
        $this->assertTrue(app(MembershipEntitlementService::class)->forService($this->cliente, $this->corte->id, '2026-10-10')['canUse']);
    }

    public function test_cancelar_a_assinatura_libera_horarios_marcados_para_depois_do_periodo_pago(): void
    {
        $dentro = $this->pelaPlano(['data' => '2026-10-05']);
        $fora = $this->pelaPlano(['data' => '2026-10-20', 'inicio_min' => 700]);
        $this->atuarComoDono();

        $this->patchJson("/api/assinantes/{$this->assinatura->id}", ['status' => 'cancelado'])->assertOk();

        $this->assertSame('plano', $dentro->fresh()->forma_pagamento);
        $this->assertSame('local', $fora->fresh()->forma_pagamento);
        $this->assertFalse((bool) $fora->fresh()->assinante);
    }

    public function test_cancelar_e_depois_excluir_nao_devolve_duas_vezes(): void
    {
        $ag = $this->agendamento(['pago' => true]); // pago no balcão: cancelamento vira crédito
        $this->atuarComoDono();

        $this->patchJson("/api/agendamentos/{$ag->id}", ['status' => 'cancelado'])->assertOk();
        $this->assertEquals(50, $this->cliente->fresh()->creditos);

        // Reabrir e cancelar de novo, e por fim excluir: o crédito não se repete.
        $this->patchJson("/api/agendamentos/{$ag->id}", ['status' => 'agendado'])->assertOk();
        $this->patchJson("/api/agendamentos/{$ag->id}", ['status' => 'cancelado'])->assertOk();
        $this->deleteJson("/api/agendamentos/{$ag->id}")->assertNoContent();

        $this->assertEquals(50, $this->cliente->fresh()->creditos);
    }

    public function test_cliente_nao_remarca_horario_que_ja_comecou_nem_em_cima_da_hora(): void
    {
        $this->tenant->update(['cancellation_limit_hours' => 0]);
        $comecou = $this->agendamento(['data' => '2026-09-20', 'inicio_min' => 8 * 60 + 30]);
        Sanctum::actingAs($this->cliente, ['*']);

        $this->patchJson("/api/agendamentos/{$comecou->id}", ['data' => '2026-09-25', 'inicioMin' => 660])->assertUnprocessable();

        $this->tenant->update(['cancellation_limit_hours' => 24]);
        $emCimaDaHora = $this->agendamento(['data' => '2026-09-20', 'inicio_min' => 15 * 60]);
        $this->patchJson("/api/agendamentos/{$emCimaDaHora->id}", ['data' => '2026-09-25', 'inicioMin' => 660])
            ->assertUnprocessable()->assertJsonValidationErrorFor('data');
    }

    public function test_equipe_corrige_horario_passado_do_plano_mesmo_com_assinatura_vencida(): void
    {
        $passado = $this->pelaPlano(['data' => '2026-09-16', 'status' => 'cancelado']);
        $this->assinatura->update(['status' => 'inadimplente']);
        $this->atuarComoDono();

        $this->patchJson("/api/agendamentos/{$passado->id}", ['status' => 'concluido'])->assertOk();
    }

    public function test_estorno_de_cobranca_antiga_nao_mexe_no_ciclo_atual(): void
    {
        $this->webhook('evt_e3', 'PAYMENT_REFUNDED', 'pay_antiga', ['status' => 'REFUNDED']);

        $this->assertSame('ativo', $this->assinatura->fresh()->status);
    }
}
