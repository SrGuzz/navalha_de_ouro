<?php

namespace Tests\Feature;

use App\Enums\PaymentStatus;
use App\Events\PaymentPaid;
use App\Jobs\ReconcilePaymentRefund;
use App\Listeners\ConfirmAppointment;
use App\Models\Agendamento;
use App\Models\Cliente;
use App\Models\Payment;
use App\Models\PaymentAccount;
use App\Models\Servico;
use App\Support\Payments\AsaasStatusMapper;
use App\Support\Payments\AsaasWebhookHandler;
use App\Support\Payments\PaymentRefundService;
use App\Support\Payments\PaymentResult;
use App\Support\Payments\PaymentStatusSynchronizer;
use App\Support\Payments\RefundView;
use App\Support\Relatorios\Recebimentos;
use Illuminate\Http\Client\ConnectionException;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Event;
use Illuminate\Support\Facades\Http;
use Illuminate\Support\Facades\Queue;
use Laravel\Sanctum\Sanctum;
use Tests\Concerns\CommittedDatabase;
use Tests\TestCase;

class RefundLifecycleTest extends TestCase
{
    use CommittedDatabase;

    private Payment $payment;

    private Agendamento $appointment;

    protected function setUp(): void
    {
        parent::setUp();
        Http::preventStrayRequests();
        $this->atuarComoDono();
        $this->garantirBarbeiro();
        $cliente = Cliente::factory()->create(['creditos' => 0]);
        $account = PaymentAccount::create(['provider' => 'asaas', 'access_token' => 'local-fake-key', 'status' => 'active']);
        $this->appointment = Agendamento::create(['cliente_id' => $cliente->id, 'barbeiro_id' => 'b1',
            'servico_nome' => 'Corte', 'data' => now()->addDays(3)->toDateString(), 'inicio_min' => 600,
            'duracao_min' => 30, 'status' => 'confirmado', 'pago' => true, 'forma_pagamento' => 'pix']);
        $this->payment = Payment::create(['agendamento_id' => $this->appointment->id, 'cliente_id' => $cliente->id,
            'payment_account_id' => $account->id, 'provider' => 'asaas', 'provider_payment_id' => 'pay_refund_local',
            'amount' => '50.00', 'platform_fee' => '0.00', 'net_amount' => '50.00', 'method' => 'pix',
            'status' => PaymentStatus::Paid, 'paid_at' => now()->subDay()]);
    }

    public function test_post_recebido_com_estorno_aguardando_autorizacao_nao_prova_devolucao(): void
    {
        Http::fake(['*/payments/*/refund' => Http::response(['status' => 'RECEIVED', 'refunds' => [
            ['status' => 'AWAITING_CRITICAL_ACTION_AUTHORIZATION', 'value' => 50],
        ]])]);
        $this->patchJson('/api/agendamentos/'.$this->appointment->id, ['status' => 'cancelado'])->assertOk();
        $this->assertSame(PaymentStatus::Paid, $this->payment->fresh()->status);
        $this->assertNull($this->payment->fresh()->refunded_at);
        $this->assertNull($this->appointment->fresh()->devolvido_em);
    }

    public function test_post_sem_status_ou_json_nao_inventa_estorno_concluido(): void
    {
        Http::fake(['*/payments/*/refund' => Http::response([], 200)]);
        $this->patchJson('/api/agendamentos/'.$this->appointment->id, ['status' => 'cancelado'])->assertUnprocessable()->assertJsonPath('code', 'refund_verification_pending');
        $this->assertSame(PaymentStatus::Paid, $this->payment->fresh()->status);
        $this->assertNull($this->payment->fresh()->refunded_at);
    }

    public function test_refund_requested_nao_e_status_financeiro_estornado(): void
    {
        $this->assertNotSame(PaymentStatus::Refunded, AsaasStatusMapper::fromStatus('REFUND_REQUESTED'));
    }

    public function test_recebido_atrasado_nao_reverte_estorno_nem_emite_paymentpaid(): void
    {
        Event::fake([PaymentPaid::class]);
        $this->payment->update(['status' => PaymentStatus::Refunded, 'refunded_at' => now()]);
        app(PaymentStatusSynchronizer::class)->sync($this->payment->id, PaymentStatus::Paid);
        $this->assertSame(PaymentStatus::Refunded, $this->payment->fresh()->status);
        Event::assertNotDispatched(PaymentPaid::class);
    }

    public function test_soma_todos_done_e_nao_duplica_movimentos(): void
    {
        Http::fake(['*/payments/*/refund' => Http::response(['status' => 'RECEIVED', 'refunds' => [
            ['status' => 'DONE', 'value' => 20], ['status' => 'DONE', 'value' => 30],
        ]])]);
        $this->patchJson('/api/agendamentos/'.$this->appointment->id, ['status' => 'cancelado'])
            ->assertOk()->assertJsonPath('refundStatus', 'completed')->assertJsonPath('refundConfirmedAmount', '50.00');
        $this->assertSame(PaymentStatus::Refunded, $this->payment->fresh()->status);
        $this->assertNotNull($this->appointment->fresh()->devolvido_em);
        $this->patchJson('/api/agendamentos/'.$this->appointment->id, ['status' => 'cancelado'])->assertOk();
        Http::assertSentCount(1);
        $this->assertDatabaseCount('payment_refund_movements', 1);
        $this->assertEquals(0, (float) $this->appointment->cliente->fresh()->creditos);
    }

    public function test_done_parcial_nao_confirma_total_e_extrato_contabiliza_so_fato(): void
    {
        Http::fake(['*/payments/*/refund' => Http::response(['status' => 'RECEIVED', 'refunds' => [
            ['status' => 'DONE', 'value' => 20], ['status' => 'PENDING', 'value' => 30],
        ]])]);
        $this->patchJson('/api/agendamentos/'.$this->appointment->id, ['status' => 'cancelado'])
            ->assertOk()->assertJsonPath('refundStatus', 'pending')->assertJsonPath('refundConfirmedAmount', '20.00');
        $this->assertSame(PaymentStatus::Paid, $this->payment->fresh()->status);
        $this->assertNull($this->payment->fresh()->refunded_at);
        $this->assertNull($this->appointment->fresh()->devolvido_em);
        $this->assertEquals(30, Recebimentos::entre(now()->subDays(2)->toDateString(), now()->toDateString(), 'UTC')->sum('valor'));
        $rows = $this->getJson('/api/clientes/'.$this->appointment->cliente_id.'/extrato?tipo=estornos')->assertOk()->json('data');
        $entry = collect($rows)->firstWhere('tipo', 'estorno');
        $this->assertSame('20.00', $entry['valor']);
        $this->assertSame('completed', $entry['refundStatus']);
        $this->assertFalse($entry['refundNeedsVerification']);
        $this->assertSame('pending', collect($rows)->firstWhere('tipo', 'servico')['refundStatus']);
    }

    public function test_webhook_done_antes_resposta_post_pendente_nao_regride(): void
    {
        Http::fake(function () {
            app(PaymentRefundService::class)->observe($this->payment, PaymentResult::ok('pay_refund_local', 'REFUNDED'), 'webhook', event: 'PAYMENT_REFUNDED');

            return Http::response(['status' => 'RECEIVED', 'refunds' => [['status' => 'PENDING', 'value' => 50]]]);
        });
        $this->patchJson('/api/agendamentos/'.$this->appointment->id, ['status' => 'cancelado'])->assertOk()->assertJsonPath('refundStatus', 'completed');
        $this->assertSame(PaymentStatus::Refunded, $this->payment->fresh()->status);
        $this->assertDatabaseCount('payment_refund_movements', 1);
    }

    public function test_timeout_e_repeticao_consultam_sem_novo_post(): void
    {
        $posts = 0;
        Http::fake(function ($request) use (&$posts) {
            if ($request->method() === 'POST') {
                $posts++;
                throw new ConnectionException('simulated timeout');
            }

            return Http::response(['status' => 'RECEIVED']);
        });
        for ($i = 0; $i < 2; $i++) {
            $this->patchJson('/api/agendamentos/'.$this->appointment->id, ['status' => 'cancelado'])
                ->assertUnprocessable()->assertJsonPath('code', 'refund_verification_pending');
        }
        $this->assertSame('confirmado', $this->appointment->fresh()->status);
        $this->assertSame('pending', $this->payment->fresh()->refundOperation->status);
        $this->assertNull($this->payment->fresh()->refundOperation->accepted_at);
        $this->assertSame(1, $posts);
        $this->assertCount(1, Http::recorded(fn ($r) => $r->method() === 'GET'));
    }

    public function test_claim_commit_antes_http_e_bloqueia_mutacoes_durante_pedido(): void
    {
        Http::fake(function ($request) {
            if ($request->method() !== 'POST') {
                return Http::response(['status' => 'RECEIVED']);
            }
            $this->assertSame(0, DB::transactionLevel());
            $this->assertDatabaseHas('payment_refund_operations', ['payment_id' => $this->payment->id, 'status' => 'requested']);
            $this->patchJson('/api/agendamentos/'.$this->appointment->id, ['status' => 'concluido'])->assertUnprocessable();
            $this->deleteJson('/api/agendamentos/'.$this->appointment->id)->assertUnprocessable();
            $this->postJson('/api/comandas', ['agendamentoId' => $this->appointment->id])->assertUnprocessable();
            (new ConfirmAppointment)->handle(new PaymentPaid($this->tenant->id, $this->payment->id));
            $this->assertSame('confirmado', $this->appointment->fresh()->status);

            return Http::response(['status' => 'RECEIVED', 'refunds' => [['status' => 'PENDING', 'value' => 50]]]);
        });
        $this->patchJson('/api/agendamentos/'.$this->appointment->id, ['status' => 'cancelado'])->assertOk();
        $this->assertSame('cancelado', $this->appointment->fresh()->status);
    }

    public function test_cancelamento_com_alteracao_e_recusado_antes_post(): void
    {
        Http::fake();
        $this->patchJson('/api/agendamentos/'.$this->appointment->id, ['status' => 'cancelado', 'observacoes' => 'outra alteração'])->assertUnprocessable();
        Http::assertNothingSent();
        $this->assertDatabaseCount('payment_refund_operations', 0);
    }

    public function test_recusa_definitiva_permite_so_retry_explicito_e_preserva_tentativa(): void
    {
        Http::fake(['*/payments/*/refund' => Http::sequence()->push(['errors' => [['code' => 'denied']]], 400)
            ->push(['status' => 'RECEIVED', 'refunds' => [['status' => 'PENDING', 'value' => 50]]])]);
        $url = '/api/agendamentos/'.$this->appointment->id;
        $this->patchJson($url, ['status' => 'cancelado'])->assertUnprocessable();
        $oldToken = $this->payment->fresh()->refundOperation->claim_token;
        $this->patchJson($url, ['status' => 'cancelado'])->assertOk();
        $operation = $this->payment->fresh()->refundOperation;
        $this->assertSame(2, $operation->attempt_version);
        $this->assertCount(1, $operation->attempts);
        $this->assertSame('cancel', $operation->attempts[0]['intent']['purpose']);
        app(PaymentRefundService::class)->observe($this->payment, PaymentResult::fail('denied', httpStatus: 400), 'post', $oldToken);
        $this->assertSame('pending', $operation->fresh()->status);
        Http::assertSentCount(2);
    }

    public function test_cancelled_sem_correlacao_de_tentativa_nao_permite_repost(): void
    {
        Http::fake(['*/payments/*/refund' => Http::response(['status' => 'RECEIVED', 'refunds' => [['status' => 'PENDING', 'value' => 50]]])]);
        $url = '/api/agendamentos/'.$this->appointment->id;
        $this->patchJson($url, ['status' => 'cancelado'])->assertOk();
        app(PaymentRefundService::class)->observe($this->payment, PaymentResult::ok('pay_refund_local', 'RECEIVED', refunds: [['status' => 'CANCELLED', 'value' => 50]]), 'get');
        $this->assertSame('pending', $this->payment->fresh()->refundOperation->status);
        $this->assertSame('cancelado', $this->appointment->fresh()->status);
        $this->patchJson($url, ['status' => 'cancelado'])->assertOk();
        $this->assertSame(1, $this->payment->fresh()->refundOperation->attempt_version);
        $this->assertCount(1, Http::recorded(fn ($r) => $r->method() === 'POST'));
    }

    public function test_intent_e_aceite_sobrevivem_falha_de_finalizacao_e_get_retoma(): void
    {
        Http::fake(['*/payments/*/refund' => Http::response(['status' => 'RECEIVED', 'refunds' => [['status' => 'PENDING', 'value' => 50]]]),
            '*/payments/pay_refund_local' => Http::response(['status' => 'REFUNDED'])]);
        $service = app(PaymentRefundService::class);
        $operation = $service->request($this->appointment, ['purpose' => 'cancel', 'actorType' => 'equipe', 'actorId' => '1', 'actorName' => 'Dono']);
        $this->assertNull($operation->finalized_at);
        $this->assertSame('confirmado', $this->appointment->fresh()->status);
        $service->reconcile($this->payment);
        $this->assertSame('cancelado', $this->appointment->fresh()->status);
        $this->assertNotNull($operation->fresh()->finalized_at);
        $this->assertCount(1, Http::recorded(fn ($r) => $r->method() === 'POST'));
    }

    public function test_legado_sem_consulta_nao_apaga_historico_nem_afirma_conclusao(): void
    {
        $this->payment->update(['status' => PaymentStatus::Refunded, 'refunded_at' => now()]);
        $view = RefundView::forPayment($this->payment->fresh());
        $this->assertTrue($view['refundNeedsVerification']);
        $this->assertSame('0.00', $view['refundConfirmedAmount']);
        $this->assertEquals(0, Recebimentos::entre(now()->subDays(2)->toDateString(), now()->toDateString(), 'UTC')->sum('valor'));
        Http::assertNothingSent();
    }

    public function test_legado_confirmado_preserva_data_e_nao_duplica_entrada(): void
    {
        $oldDate = now()->subHours(3)->startOfSecond();
        $this->payment->update(['status' => PaymentStatus::Refunded, 'refunded_at' => $oldDate]);
        Http::fake(['*/payments/pay_refund_local' => Http::response(['status' => 'REFUNDED'])]);
        app(PaymentRefundService::class)->reconcile($this->payment->fresh());
        $this->assertTrue($oldDate->equalTo($this->payment->fresh()->refunded_at));
        $this->assertSame('completed', $this->payment->fresh()->refundOperation->status);
        $this->assertDatabaseCount('payment_refund_movements', 0);
        $this->assertEquals(0, Recebimentos::entre(now()->subDays(2)->toDateString(), now()->toDateString(), 'UTC')->sum('valor'));
        $this->assertCount(0, Http::recorded(fn ($r) => $r->method() === 'POST'));
    }

    public function test_legado_prematuro_corrige_somente_apos_fato_externo(): void
    {
        $this->payment->update(['status' => PaymentStatus::Refunded, 'refunded_at' => now()]);
        $this->appointment->forceFill(['devolvido_em' => now()])->save();
        Http::fake(['*/payments/pay_refund_local' => Http::response(['status' => 'RECEIVED', 'refunds' => [['status' => 'AWAITING_CRITICAL_ACTION_AUTHORIZATION', 'value' => 50]]])]);
        app(PaymentRefundService::class)->reconcile($this->payment->fresh());
        $this->assertSame(PaymentStatus::Paid, $this->payment->fresh()->status);
        $this->assertNull($this->payment->fresh()->refunded_at);
        $this->assertNull($this->appointment->fresh()->devolvido_em);
        $this->assertNotNull($this->payment->fresh()->refundOperation->legacy_refunded_at);
        $this->assertEquals(50, Recebimentos::entre(now()->subDays(2)->toDateString(), now()->toDateString(), 'UTC')->sum('valor'));
    }

    public function test_webhook_sem_id_nao_deduplica_snapshots_de_refunds_diferentes(): void
    {
        $handler = app(AsaasWebhookHandler::class);
        foreach ([20, 50, 50] as $amount) {
            $handler->handle(['event' => 'PAYMENT_PARTIALLY_REFUNDED', 'payment' => ['id' => 'pay_refund_local', 'status' => 'RECEIVED', 'refunds' => [['status' => 'DONE', 'value' => $amount]]]]);
        }
        $this->assertDatabaseCount('payment_webhook_events', 2);
        $this->assertDatabaseCount('payment_refund_movements', 2);
        $this->assertSame('50.00', $this->payment->fresh()->refundOperation->confirmed_amount);
    }

    public function test_scheduler_inclui_cartao_pendente_antigo_sem_novo_post(): void
    {
        Queue::fake();
        $this->payment->update(['method' => 'credit_card', 'created_at' => now()->subDays(40)]);
        app(PaymentRefundService::class)->observe($this->payment, PaymentResult::ok('pay_refund_local', 'REFUND_REQUESTED'), 'get');
        $this->artisan('payments:reconcile-pix')->assertSuccessful();
        Queue::assertPushed(ReconcilePaymentRefund::class, fn ($job) => $job->paymentId === $this->payment->id);
        Http::assertNothingSent();
    }

    public function test_get_iniciado_antes_aceite_post_nao_libera_retry(): void
    {
        Http::fake(['*/payments/*/refund' => Http::response([], 200)]);
        $url = '/api/agendamentos/'.$this->appointment->id;
        $this->patchJson($url, ['status' => 'cancelado'])->assertUnprocessable();
        $operation = $this->payment->fresh()->refundOperation;
        Http::fake(function ($request) use ($operation) {
            app(PaymentRefundService::class)->observe($this->payment, PaymentResult::ok('pay_refund_local', 'RECEIVED', refunds: [['status' => 'PENDING', 'value' => 50]]), 'post', $operation->claim_token);

            return Http::response(['status' => 'RECEIVED', 'refunds' => [['status' => 'CANCELLED', 'value' => 50]]]);
        });
        app(PaymentRefundService::class)->reconcile($this->payment);
        $this->assertSame('pending', $operation->fresh()->status);
        $this->assertNotNull($operation->fresh()->accepted_at);
        $this->assertSame(1, $operation->fresh()->attempt_version);
        $this->assertSame('post', $operation->fresh()->evidence['source']);
    }

    public function test_cliente_repete_cancelamento_aceito_sem_novo_post_e_sem_liberar_remarca(): void
    {
        Http::fake(['*/payments/*/refund' => Http::response(['status' => 'RECEIVED', 'refunds' => [['status' => 'PENDING', 'value' => 50]]]),
            '*/payments/pay_refund_local' => Http::response(['status' => 'RECEIVED', 'refunds' => [['status' => 'PENDING', 'value' => 50]]])]);
        Sanctum::actingAs($this->appointment->cliente);
        $url = '/api/agendamentos/'.$this->appointment->id;
        $this->patchJson($url, ['status' => 'cancelado'])->assertOk();
        $this->patchJson($url, ['status' => 'cancelado'])->assertOk();
        $this->patchJson($url, ['status' => 'cancelado', 'inicioMin' => 800])->assertUnprocessable();
        $this->assertSame(1, $this->payment->fresh()->refundOperation->attempt_version);
        $this->assertCount(1, Http::recorded(fn ($r) => $r->method() === 'POST'));
    }

    public function test_reabrir_e_cancelar_apos_estorno_concluido_sem_nova_cobranca(): void
    {
        Http::fake(['*/payments/*/refund' => Http::response(['status' => 'REFUNDED'])]);
        $url = '/api/agendamentos/'.$this->appointment->id;
        $this->patchJson($url, ['status' => 'cancelado'])->assertOk();
        $this->patchJson($url, ['status' => 'confirmado'])->assertOk();
        $this->patchJson($url, ['status' => 'cancelado'])->assertOk()->assertJsonPath('status', 'cancelado');
        Http::assertSentCount(1);
        $this->assertDatabaseCount('payment_refund_movements', 1);
    }

    public function test_reabrir_e_cancelar_nova_pending_cancela_cobranca_nova_sem_reestornar_antiga(): void
    {
        Http::fake(['*/payments/*/refund' => Http::response(['status' => 'REFUNDED']), '*/payments/pay_new_pending' => Http::response(['deleted' => true])]);
        $url = '/api/agendamentos/'.$this->appointment->id;
        $this->patchJson($url, ['status' => 'cancelado'])->assertOk();
        $this->patchJson($url, ['status' => 'confirmado'])->assertOk();
        $pending = $this->payment->replicate()->fill(['provider_payment_id' => 'pay_new_pending', 'status' => PaymentStatus::Pending, 'paid_at' => null, 'refunded_at' => null]);
        $pending->save();
        $this->patchJson($url, ['status' => 'cancelado'])->assertOk()->assertJsonPath('status', 'cancelado');
        $this->assertSame(PaymentStatus::Cancelled, $pending->fresh()->status);
        $this->assertCount(1, Http::recorded(fn ($r) => $r->method() === 'POST'));
        $this->assertCount(1, Http::recorded(fn ($r) => $r->method() === 'DELETE'));
    }

    public function test_legado_webhook_done_parcial_e_get_igual_materializam_movimento_apos_remover_baseline(): void
    {
        $this->payment->update(['status' => PaymentStatus::Refunded, 'refunded_at' => now()]);
        $evidence = PaymentResult::ok('pay_refund_local', 'RECEIVED', refunds: [['status' => 'DONE', 'value' => 20], ['status' => 'PENDING', 'value' => 30]]);
        app(PaymentRefundService::class)->observe($this->payment->fresh(), $evidence, 'webhook', event: 'PAYMENT_PARTIALLY_REFUNDED');
        $this->assertDatabaseCount('payment_refund_movements', 0);
        Http::fake(['*/payments/pay_refund_local' => Http::response(['status' => 'RECEIVED', 'refunds' => $evidence->refunds])]);
        app(PaymentRefundService::class)->reconcile($this->payment->fresh());
        $this->assertEquals(20, $this->payment->fresh()->refundOperation->movements->sum('amount'));
        $this->assertEquals(30, Recebimentos::entre(now()->subDays(2)->toDateString(), now()->toDateString(), 'UTC')->sum('valor'));
    }

    public function test_get_estorno_legado_antigo_nao_altera_flags_de_pagamento_novo(): void
    {
        $this->payment->update(['status' => PaymentStatus::Refunded, 'refunded_at' => now()->subHours(2)]);
        $newPayment = $this->payment->replicate()->fill(['provider_payment_id' => 'pay_new_paid', 'status' => PaymentStatus::Paid, 'paid_at' => now(), 'refunded_at' => null]);
        $newPayment->save();
        $this->appointment->forceFill(['pago' => true, 'devolvido_em' => null])->save();
        Http::fake(['*/payments/pay_refund_local' => Http::response(['status' => 'REFUNDED'])]);
        app(PaymentRefundService::class)->reconcile($this->payment->fresh());
        $this->assertTrue($this->appointment->fresh()->pago);
        $this->assertNull($this->appointment->fresh()->devolvido_em);
        $this->assertSame(PaymentStatus::Paid, $newPayment->fresh()->status);
    }

    public function test_legado_done_maior_que_get_tardio_materializa_todo_fato_confirmado(): void
    {
        $this->payment->update(['status' => PaymentStatus::Refunded, 'refunded_at' => now()]);
        app(PaymentRefundService::class)->observe($this->payment->fresh(), PaymentResult::ok('pay_refund_local', 'RECEIVED', refunds: [['status' => 'DONE', 'value' => 30]]), 'webhook', event: 'PAYMENT_PARTIALLY_REFUNDED');
        Http::fake(['*/payments/pay_refund_local' => Http::response(['status' => 'RECEIVED', 'refunds' => [['status' => 'DONE', 'value' => 20], ['status' => 'PENDING', 'value' => 30]]])]);
        app(PaymentRefundService::class)->reconcile($this->payment->fresh());
        $operation = $this->payment->fresh()->refundOperation;
        $this->assertSame('30.00', $operation->confirmed_amount);
        $this->assertEquals(30, $operation->movements->sum('amount'));
        $this->assertEquals(20, Recebimentos::entre(now()->subDays(2)->toDateString(), now()->toDateString(), 'UTC')->sum('valor'));
    }

    public function test_recusa_post_zero_done_preserva_quitacao_do_servico_na_comanda(): void
    {
        $service = Servico::create(['nome' => 'Corte', 'preco' => 50, 'duracao_min' => 30, 'comissao_pct' => 40, 'tipo' => 'servico', 'ativo' => true]);
        $this->appointment->update(['servico_id' => $service->id]);
        Http::fake(['*/payments/*/refund' => Http::response(['errors' => [['code' => 'denied']]], 400)]);
        $this->patchJson('/api/agendamentos/'.$this->appointment->id, ['status' => 'cancelado'])->assertUnprocessable();
        $this->postJson('/api/comandas', ['agendamentoId' => $this->appointment->id])->assertCreated();
        $this->assertDatabaseHas('comanda_itens', ['servico_id' => $service->id, 'payment_id' => $this->payment->id]);
        $this->assertSame(PaymentStatus::Paid, $this->payment->fresh()->status);
        Http::assertSentCount(1);
    }

    public function test_intent_cancel_ativo_nao_pode_ser_reutilizado_como_delete(): void
    {
        Http::fake(['*/payments/*/refund' => Http::response(['status' => 'RECEIVED', 'refunds' => [['status' => 'PENDING', 'value' => 50]]]),
            '*/payments/pay_refund_local' => Http::response(['status' => 'RECEIVED', 'refunds' => [['status' => 'PENDING', 'value' => 50]]])]);
        $operation = app(PaymentRefundService::class)->request($this->appointment, ['purpose' => 'cancel', 'actorType' => 'equipe', 'actorId' => '1', 'actorName' => 'Dono']);
        $this->deleteJson('/api/agendamentos/'.$this->appointment->id)->assertUnprocessable();
        $this->assertDatabaseHas('agendamentos', ['id' => $this->appointment->id, 'status' => 'confirmado']);
        $this->assertNull($operation->fresh()->finalized_at);
        $this->assertCount(1, Http::recorded(fn ($r) => $r->method() === 'POST'));
    }

    public function test_operacao_externa_sem_intent_associa_cancelamento_autorizado_sem_post(): void
    {
        $result = PaymentResult::ok('pay_refund_local', 'RECEIVED', refunds: [['status' => 'PENDING', 'value' => 50]]);
        app(PaymentRefundService::class)->observe($this->payment, $result, 'webhook', event: 'PAYMENT_REFUND_IN_PROGRESS');
        Http::fake(['*/payments/pay_refund_local' => Http::response(['status' => 'RECEIVED', 'refunds' => $result->refunds])]);
        $this->patchJson('/api/agendamentos/'.$this->appointment->id, ['status' => 'cancelado'])->assertOk()->assertJsonPath('status', 'cancelado');
        $operation = $this->payment->fresh()->refundOperation;
        $this->assertSame('cancel', $operation->intent['purpose']);
        $this->assertNotNull($operation->finalized_at);
        $this->assertCount(0, Http::recorded(fn ($r) => $r->method() === 'POST'));
    }
}
