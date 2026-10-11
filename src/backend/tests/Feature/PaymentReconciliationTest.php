<?php

namespace Tests\Feature;

use App\Enums\PaymentStatus;
use App\Events\PaymentPaid;
use App\Jobs\ExpirePixPayment;
use App\Jobs\ReconcilePixPayment;
use App\Models\Agendamento;
use App\Models\Payment;
use App\Models\PaymentAccount;
use App\Models\Scopes\TenantScope;
use App\Models\Tenant;
use App\Support\CurrentTenant;
use App\Support\Payments\PaymentStatusSynchronizer;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\Event;
use Illuminate\Support\Facades\Http;
use Illuminate\Support\Facades\Queue;
use Tests\TestCase;

/**
 * Fase E.1 — reconciliação ativa de PIX pendentes. Scheduler só despacha; o Job
 * consulta o provider e aplica a MESMA regra do webhook (PaymentStatusSynchronizer),
 * sem duplicar efeitos e sem transformar falha de consulta em "failed".
 */
class PaymentReconciliationTest extends TestCase
{
    use RefreshDatabase;

    protected function setUp(): void
    {
        parent::setUp();
        config()->set('payments.asaas.environment', 'sandbox');
    }

    private function pendente(Tenant $tenant, string $providerPaymentId, ?string $agendamentoId = null, string $status = 'pending'): Payment
    {
        return app(CurrentTenant::class)->run($tenant, function () use ($providerPaymentId, $agendamentoId, $status) {
            $conta = PaymentAccount::create(['provider' => 'asaas', 'access_token' => 'KEY', 'status' => 'active']);

            return Payment::create([
                'agendamento_id' => $agendamentoId, 'payment_account_id' => $conta->id, 'provider' => 'asaas',
                'provider_payment_id' => $providerPaymentId, 'amount' => '30.00', 'platform_fee' => '0.00',
                'net_amount' => '30.00', 'method' => 'pix', 'status' => $status, 'expires_at' => now()->addMinutes(30),
            ]);
        });
    }

    private function fakeFind(string $status, int $http = 200): void
    {
        Http::fake(['*/payments/*' => Http::response(['status' => $status], $http)]);
    }

    private function reload(string $id): Payment
    {
        return Payment::withoutGlobalScope(TenantScope::class)->find($id);
    }

    private function rodarJob(Tenant $tenant, string $paymentId): void
    {
        (new ReconcilePixPayment($tenant->id, $paymentId))->handle(app(PaymentStatusSynchronizer::class));
    }

    public function test_scheduler_despacha_apenas_pix_pendentes_elegiveis(): void
    {
        Queue::fake();
        $elegivel = $this->pendente($this->tenant, 'pay_1');
        $pago = $this->pendente($this->tenant, 'pay_2', status: 'paid');
        $semId = app(CurrentTenant::class)->run($this->tenant, fn () => Payment::create([
            'provider' => 'asaas', 'amount' => '30.00', 'platform_fee' => '0.00', 'net_amount' => '30.00',
            'method' => 'pix', 'status' => 'pending',
        ]));

        $this->artisan('payments:reconcile-pix')->assertSuccessful();

        Queue::assertPushed(ReconcilePixPayment::class, fn ($job) => $job->paymentId === $elegivel->id);
        Queue::assertNotPushed(ReconcilePixPayment::class, fn ($job) => $job->paymentId === $pago->id);
        Queue::assertNotPushed(ReconcilePixPayment::class, fn ($job) => $job->paymentId === $semId->id);
    }

    public function test_pagamento_remoto_paid_atualiza_local(): void
    {
        Queue::fake(); // não executa notificações encadeadas
        $this->fakeFind('RECEIVED');
        $p = $this->pendente($this->tenant, 'pay_1');

        $this->rodarJob($this->tenant, $p->id);

        $fresco = $this->reload($p->id);
        $this->assertSame(PaymentStatus::Paid, $fresco->status);
        $this->assertNotNull($fresco->paid_at);
    }

    public function test_payment_ja_paid_nao_e_reprocessado(): void
    {
        Http::fake();
        $p = $this->pendente($this->tenant, 'pay_1', status: 'paid');

        $this->rodarJob($this->tenant, $p->id);

        Http::assertNothingSent(); // nem consulta o provider
        $this->assertSame(PaymentStatus::Paid, $this->reload($p->id)->status);
    }

    public function test_webhook_e_reconciliation_nao_duplicam_paymentpaid(): void
    {
        Event::fake([PaymentPaid::class]);
        $p = $this->pendente($this->tenant, 'pay_1');
        $sync = app(PaymentStatusSynchronizer::class);

        // Mesmo pagamento detectado por webhook e reconciliação.
        $sync->sync($p->id, PaymentStatus::Paid);
        $sync->sync($p->id, PaymentStatus::Paid);

        Event::assertDispatchedTimes(PaymentPaid::class, 1);
        $this->assertSame(PaymentStatus::Paid, $this->reload($p->id)->status);
    }

    public function test_erro_de_api_nao_marca_failed(): void
    {
        Queue::fake();
        $this->fakeFind('RECEIVED', http: 500); // provider indisponível
        $p = $this->pendente($this->tenant, 'pay_1');

        try {
            $this->rodarJob($this->tenant, $p->id);
            $this->fail('Esperava exceção para a fila retentar.');
        } catch (\RuntimeException) {
            // Esperado.
        }

        // Continua pending — falha de consulta ≠ pagamento falho.
        $this->assertSame(PaymentStatus::Pending, $this->reload($p->id)->status);
    }

    public function test_pix_expirado_libera_o_horario_reservado(): void
    {
        Queue::fake();
        $this->fakeFind('OVERDUE');
        $agendamento = app(CurrentTenant::class)->run($this->tenant, fn () => Agendamento::factory()->create([
            'status' => 'aguardando_pagamento',
        ]));
        $p = $this->pendente($this->tenant, 'pay_1', $agendamento->id);

        $this->rodarJob($this->tenant, $p->id);

        $this->assertSame(PaymentStatus::Expired, $this->reload($p->id)->status);
        $this->assertSame('cancelado', app(CurrentTenant::class)->run(
            $this->tenant,
            fn () => Agendamento::find($agendamento->id)->status,
        ));
    }

    public function test_pagamento_de_a_nunca_afeta_b(): void
    {
        Queue::fake();
        $this->fakeFind('RECEIVED');
        $tenantB = $this->criarTenant('tenant-b', 'tenant-b');
        $pA = $this->pendente($this->tenant, 'pay_a');
        $pB = $this->pendente($tenantB, 'pay_b');

        $this->rodarJob($this->tenant, $pA->id);

        $this->assertSame(PaymentStatus::Paid, $this->reload($pA->id)->status);
        $this->assertSame(PaymentStatus::Pending, $this->reload($pB->id)->status);
    }

    /** PIX com o prazo já vencido, segurando um horário. */
    private function vencido(): array
    {
        $ag = app(CurrentTenant::class)->run($this->tenant, fn () => Agendamento::factory()->create(['status' => 'aguardando_pagamento']));
        $payment = $this->pendente($this->tenant, 'pay_1', $ag->id);
        $payment->forceFill(['expires_at' => now()->subMinute()])->save();

        return [$payment, $ag];
    }

    /** Asaas falso: GET devolve os status na ordem; DELETE responde $delete. */
    private function fakeAsaas(array $statusNaOrdem, int $delete = 200): void
    {
        Http::fake(function ($req) use (&$statusNaOrdem, $delete) {
            if ($req->method() === 'DELETE') {
                return Http::response($delete === 200 ? ['deleted' => true] : ['errors' => [['code' => 'invalid_action']]], $delete);
            }

            return Http::response(['status' => count($statusNaOrdem) > 1 ? array_shift($statusNaOrdem) : $statusNaOrdem[0]], 200);
        });
    }

    private function expirar(string $paymentId): void
    {
        (new ExpirePixPayment($this->tenant->id, $paymentId))->handle(app(PaymentStatusSynchronizer::class));
    }

    public function test_fim_do_prazo_cancela_a_cobranca_e_libera_o_horario(): void
    {
        [$payment, $ag] = $this->vencido();
        $this->fakeAsaas(['PENDING']);

        $this->expirar($payment->id);

        $this->assertSame(PaymentStatus::Expired, $this->reload($payment->id)->status);
        $this->assertSame('cancelado', Agendamento::withoutGlobalScope(TenantScope::class)->find($ag->id)->status);
        Http::assertSent(fn ($req) => $req->method() === 'DELETE' && str_ends_with($req->url(), '/payments/pay_1'));
    }

    public function test_pago_no_ultimo_instante_confirma_em_vez_de_cancelar(): void
    {
        Event::fake([PaymentPaid::class]);
        [$payment] = $this->vencido();
        $this->fakeAsaas(['RECEIVED']);

        $this->expirar($payment->id);

        $this->assertSame(PaymentStatus::Paid, $this->reload($payment->id)->status);
        Http::assertNotSent(fn ($req) => $req->method() === 'DELETE');
        Event::assertDispatched(PaymentPaid::class);
    }

    public function test_provider_recusa_cancelar_porque_acabou_de_ser_pago(): void
    {
        Event::fake([PaymentPaid::class]);
        [$payment] = $this->vencido();
        $this->fakeAsaas(['PENDING', 'RECEIVED'], delete: 400);

        $this->expirar($payment->id);

        $this->assertSame(PaymentStatus::Paid, $this->reload($payment->id)->status);
        Event::assertDispatched(PaymentPaid::class);
    }

    public function test_sem_conseguir_cancelar_nem_confirmar_tenta_de_novo_e_mantem_o_horario(): void
    {
        [$payment, $ag] = $this->vencido();
        $this->fakeAsaas(['PENDING'], delete: 500);

        try {
            $this->expirar($payment->id);
            $this->fail('Deveria lançar para a fila tentar de novo.');
        } catch (\RuntimeException) {
        }

        $this->assertSame(PaymentStatus::Pending, $this->reload($payment->id)->status);
        $this->assertSame('aguardando_pagamento', Agendamento::withoutGlobalScope(TenantScope::class)->find($ag->id)->status);
    }

    public function test_ainda_no_prazo_nao_consulta_nem_cancela(): void
    {
        Http::fake();
        $payment = $this->pendente($this->tenant, 'pay_1'); // vence em 30 min

        $this->expirar($payment->id);

        Http::assertNothingSent();
        $this->assertSame(PaymentStatus::Pending, $this->reload($payment->id)->status);
    }

    public function test_reconciliacao_manda_o_vencido_para_a_expiracao(): void
    {
        Queue::fake();
        [$vencido] = $this->vencido();
        $noPrazo = $this->pendente($this->tenant, 'pay_2');

        $this->artisan('payments:reconcile-pix')->assertSuccessful();

        Queue::assertPushed(ExpirePixPayment::class, fn ($job) => $job->paymentId === $vencido->id);
        Queue::assertNotPushed(ReconcilePixPayment::class, fn ($job) => $job->paymentId === $vencido->id);
        Queue::assertPushed(ReconcilePixPayment::class, fn ($job) => $job->paymentId === $noPrazo->id);
    }
}
