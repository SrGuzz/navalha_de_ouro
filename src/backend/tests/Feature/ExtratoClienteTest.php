<?php

namespace Tests\Feature;

use App\Enums\PaymentMethod;
use App\Enums\PaymentStatus;
use App\Models\Agendamento;
use App\Models\Assinatura;
use App\Models\AssinaturaCobranca;
use App\Models\Cliente;
use App\Models\Comanda;
use App\Models\Payment;
use App\Models\PaymentAccount;
use App\Models\Plano;
use App\Models\Scopes\TenantScope;
use App\Support\CurrentTenant;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Http\Client\Request;
use Illuminate\Support\Facades\Http;
use Illuminate\Support\Str;
use Laravel\Sanctum\Sanctum;
use Tests\TestCase;

/**
 * Extrato do cliente: serviços pagos pelo app, mensalidades da assinatura
 * (registradas pelo webhook/backfill), atendimentos pagos no balcão e estornos,
 * só do próprio cliente.
 */
class ExtratoClienteTest extends TestCase
{
    use RefreshDatabase;

    private Cliente $cliente;

    private Plano $plano;

    private PaymentAccount $conta;

    protected function setUp(): void
    {
        parent::setUp();
        config()->set('payments.asaas.environment', 'sandbox');
        config()->set('payments.asaas.api_key', 'sandbox-key');
        config()->set('payments.asaas.webhook_token', 'webhook-key');

        $this->conta = PaymentAccount::create(['provider' => 'asaas', 'access_token' => 'sandbox-key', 'status' => 'active', 'credit_card_enabled' => true]);
        $this->cliente = Cliente::factory()->create(['nome' => 'Thiago Prado']);
        $this->plano = Plano::create(['nome' => 'Plano Ouro', 'preco_mensal' => '89.90', 'ciclo' => 'mensal']);
        Sanctum::actingAs($this->cliente);
    }

    private function assinatura(?Cliente $cliente = null): Assinatura
    {
        return Assinatura::create([
            'cliente_id' => ($cliente ?? $this->cliente)->id, 'plano_id' => $this->plano->id, 'status' => 'ativo',
            'provider' => 'asaas', 'provider_subscription_id' => 'sub_'.Str::random(6), 'contracted_price' => '89.90',
        ]);
    }

    private function agendamento(string $servico = 'Corte', ?Cliente $cliente = null): Agendamento
    {
        $this->garantirBarbeiro('b1', ['nome' => 'Rafael']);

        return Agendamento::create([
            'id' => (string) Str::ulid(), 'cliente_id' => ($cliente ?? $this->cliente)->id, 'cliente_nome' => 'Thiago',
            'barbeiro_id' => 'b1', 'servico_nome' => $servico, 'data' => '2026-09-10', 'inicio_min' => 600,
            'duracao_min' => 30, 'status' => 'confirmado', 'pago' => true, 'assinante' => false, 'forma_pagamento' => 'pix',
        ]);
    }

    private function pagamento(Agendamento $ag, PaymentStatus $status, array $o = []): Payment
    {
        $criadoEm = $o['created_at'] ?? null;
        unset($o['created_at']);
        $p = Payment::create(array_merge([
            'agendamento_id' => $ag->id, 'cliente_id' => $ag->cliente_id, 'payment_account_id' => $this->conta->id,
            'provider' => 'asaas', 'provider_payment_id' => 'pay_'.Str::random(8), 'amount' => '50.00',
            'platform_fee' => '0.00', 'net_amount' => '50.00', 'method' => PaymentMethod::Pix, 'status' => $status,
            'pix_payload' => '00020126PIXSECRETO', 'paid_at' => $status === PaymentStatus::Paid || $status === PaymentStatus::Refunded ? '2026-09-09 15:00:00' : null,
        ], $o));
        if ($criadoEm) {
            $p->forceFill(['created_at' => $criadoEm])->saveQuietly();
        }

        return $p;
    }

    private function webhook(array $payload)
    {
        return $this->postJson('/api/webhooks/payments/asaas', $payload, ['asaas-access-token' => 'webhook-key']);
    }

    /* ---------------- cobranças da assinatura (webhook) ---------------- */

    public function test_webhook_registra_cobranca_da_assinatura_sem_regredir_e_sem_duplicar(): void
    {
        $sub = $this->assinatura();
        $pagamento = ['id' => 'pay_ciclo_1', 'subscription' => $sub->provider_subscription_id, 'value' => 89.90, 'billingType' => 'CREDIT_CARD', 'dueDate' => '2026-09-05'];

        $this->webhook(['id' => 'evt_1', 'event' => 'PAYMENT_CREATED', 'payment' => $pagamento + ['status' => 'PENDING']])->assertOk();
        $this->webhook(['id' => 'evt_2', 'event' => 'PAYMENT_CONFIRMED', 'payment' => $pagamento + ['status' => 'CONFIRMED', 'confirmedDate' => '2026-09-05']])->assertOk();
        $this->webhook(['id' => 'evt_2', 'event' => 'PAYMENT_CONFIRMED', 'payment' => $pagamento + ['status' => 'CONFIRMED']])->assertOk(); // duplicado
        $this->webhook(['id' => 'evt_0', 'event' => 'PAYMENT_OVERDUE', 'payment' => $pagamento + ['status' => 'OVERDUE']])->assertOk(); // fora de ordem

        $cobrancas = AssinaturaCobranca::all();
        $this->assertCount(1, $cobrancas);
        $this->assertSame(PaymentStatus::Paid, $cobrancas[0]->status);
        $this->assertSame('2026-09-05', $cobrancas[0]->paid_at->toDateString());
        $this->assertSame(PaymentMethod::CreditCard, $cobrancas[0]->method);
        $this->assertSame('Plano Ouro', $cobrancas[0]->plano_nome);
        $this->assertSame($this->tenant->id, $cobrancas[0]->tenant_id);

        $this->webhook(['id' => 'evt_3', 'event' => 'PAYMENT_REFUNDED', 'payment' => $pagamento + ['status' => 'REFUNDED']])->assertOk();
        $this->assertSame(PaymentStatus::Refunded, $cobrancas[0]->fresh()->status);
        $this->assertNotNull($cobrancas[0]->fresh()->refunded_at);
    }

    public function test_cartao_recusado_na_mensalidade_aparece_como_recusado(): void
    {
        $sub = $this->assinatura();
        $this->webhook(['id' => 'evt_r', 'event' => 'PAYMENT_CREDIT_CARD_CAPTURE_REFUSED', 'payment' => [
            'id' => 'pay_r', 'subscription' => $sub->provider_subscription_id, 'value' => 89.90, 'status' => 'PENDING', 'dueDate' => '2026-09-05', 'billingType' => 'CREDIT_CARD',
        ]])->assertOk();

        $this->getJson('/api/cliente/extrato?tipo=assinatura')->assertOk()
            ->assertJsonPath('data.0.status', 'recusado')
            ->assertJsonPath('data.0.vencimento', '2026-09-05')
            ->assertJsonPath('resumo.pago', '0.00');
        $this->assertSame('inadimplente', $sub->fresh()->status);
    }

    /* ------------------------------ extrato ------------------------------ */

    public function test_extrato_reune_servicos_assinatura_balcao_e_estornos(): void
    {
        $pago = $this->pagamento($this->agendamento('Corte'), PaymentStatus::Paid, ['paid_at' => now()->subDays(20)]);
        $this->pagamento($this->agendamento('Barba'), PaymentStatus::Pending, ['expires_at' => now()->subHour(), 'created_at' => now()->subDays(5)]);
        $this->pagamento($this->agendamento('Sobrancelha'), PaymentStatus::Refunded, [
            'method' => PaymentMethod::CreditCard, 'amount' => '30.00', 'paid_at' => now()->subDays(10), 'refunded_at' => now()->subDays(9),
        ]);

        $sub = $this->assinatura();
        AssinaturaCobranca::create([
            'assinatura_id' => $sub->id, 'cliente_id' => $this->cliente->id, 'provider_payment_id' => 'pay_ass_1',
            'plano_nome' => 'Plano Ouro', 'amount' => '89.90', 'status' => PaymentStatus::Paid,
            'method' => PaymentMethod::CreditCard, 'due_date' => now()->subDays(15)->toDateString(), 'paid_at' => now()->subDays(15),
        ]);

        $comanda = Comanda::create(['numero' => '7', 'cliente_id' => $this->cliente->id, 'cliente_nome' => 'Thiago', 'barbeiro_nome' => 'Rafael', 'status' => 'fechada', 'fechada_em' => now()->subDays(2)]);
        $comanda->itens()->create(['nome' => 'Corte', 'tipo' => 'servico', 'quantidade' => 1, 'valor' => 50, 'coberto' => true]);
        $comanda->itens()->create(['nome' => 'Pomada', 'tipo' => 'produto', 'quantidade' => 2, 'valor' => 25, 'coberto' => false]);
        $comanda->pagamentos()->create(['forma' => 'pix', 'valor' => 30]);
        $comanda->pagamentos()->create(['forma' => 'dinheiro', 'valor' => 20]);

        $resp = $this->getJson('/api/cliente/extrato')->assertOk();
        $itens = collect($resp->json('data'));

        $this->assertSame(
            ['presencial', 'servico', 'estorno', 'servico', 'assinatura', 'servico'],
            $itens->pluck('tipo')->all(),
            'ordem cronológica decrescente',
        );
        $balcao = $itens->firstWhere('tipo', 'presencial');
        $this->assertSame('50.00', $balcao['valor']);
        $this->assertSame('misto', $balcao['metodo']);
        $this->assertStringContainsString('2× Pomada', $balcao['detalhe']);
        $this->assertStringContainsString('Corte (plano)', $balcao['detalhe']);
        $this->assertCount(2, $balcao['partes']);

        $estorno = $itens->firstWhere('tipo', 'estorno');
        $this->assertSame('entrada', $estorno['sentido']);
        $this->assertSame('30.00', $estorno['valor']);
        $this->assertSame('estornado', $itens->firstWhere('titulo', 'Sobrancelha')['status']);
        $this->assertSame('expirado', $itens->firstWhere('titulo', 'Barba')['status']);
        $corte = $itens->firstWhere('id', 'pag_'.$pago->id);
        $this->assertSame('pago', $corte['status']);
        $this->assertStringContainsString('Rafael', $corte['detalhe']);

        // Pago = 50 (corte) + 30 (sobrancelha, depois estornada) + 89,90 + 50 (balcão).
        $resp->assertJsonPath('resumo.pago', '219.90')
            ->assertJsonPath('resumo.estornado', '30.00')
            ->assertJsonPath('resumo.liquido', '189.90')
            ->assertJsonPath('resumo.emAberto.quantidade', 0);

        // Nada do provider/PIX vaza.
        foreach (['PIXSECRETO', 'pay_ass_1', $pago->provider_payment_id, 'sub_'] as $sensivel) {
            $this->assertStringNotContainsString($sensivel, $resp->getContent());
        }

        $this->getJson('/api/cliente/extrato?tipo=presencial')->assertOk()->assertJsonCount(1, 'data');
        $this->getJson('/api/cliente/extrato?tipo=estornos')->assertOk()->assertJsonCount(1, 'data');
        $this->getJson('/api/cliente/extrato?tipo=xpto')->assertStatus(422);
    }

    public function test_extrato_paginado(): void
    {
        foreach (range(1, 23) as $i) {
            $this->pagamento($this->agendamento("Serviço {$i}"), PaymentStatus::Paid, ['paid_at' => now()->subDays($i)]);
        }

        $this->getJson('/api/cliente/extrato')->assertOk()
            ->assertJsonCount(20, 'data')->assertJsonPath('meta.lastPage', 2)->assertJsonPath('meta.total', 23);
        $this->getJson('/api/cliente/extrato?page=2')->assertOk()->assertJsonCount(3, 'data')
            ->assertJsonPath('data.2.titulo', 'Serviço 23');
    }

    public function test_cliente_so_ve_o_proprio_extrato(): void
    {
        $outro = Cliente::factory()->create();
        $this->pagamento($this->agendamento('Do outro', $outro), PaymentStatus::Paid);
        $this->pagamento($this->agendamento('Meu'), PaymentStatus::Paid);

        // Cobrança de outra barbearia com o mesmo id de cliente não aparece.
        $outroTenant = $this->criarTenant('outra', 'outra');
        app(CurrentTenant::class)->run($outroTenant, function () {
            $conta = PaymentAccount::create(['provider' => 'asaas', 'access_token' => 'k', 'status' => 'active']);
            Payment::create([
                'cliente_id' => $this->cliente->id, 'payment_account_id' => $conta->id, 'provider' => 'asaas',
                'provider_payment_id' => 'pay_outra', 'amount' => '999.00', 'platform_fee' => 0, 'net_amount' => '999.00',
                'method' => PaymentMethod::Pix, 'status' => PaymentStatus::Paid, 'paid_at' => now(),
            ]);
        });
        $this->assertSame(3, Payment::withoutGlobalScope(TenantScope::class)->count());

        $this->getJson('/api/cliente/extrato')->assertOk()
            ->assertJsonCount(1, 'data')->assertJsonPath('data.0.titulo', 'Meu');
    }

    public function test_equipe_e_visitante_nao_acessam_o_extrato(): void
    {
        $this->atuarComoDono();
        $this->getJson('/api/cliente/extrato')->assertForbidden();

        $this->app['auth']->forgetGuards();
        $this->getJson('/api/cliente/extrato', ['Authorization' => ''])->assertUnauthorized();
    }

    /* ------------------------------- painel ------------------------------- */

    public function test_equipe_do_caixa_ve_o_extrato_do_cliente_no_painel(): void
    {
        $this->pagamento($this->agendamento('Corte'), PaymentStatus::Paid);
        $outro = Cliente::factory()->create();
        $this->pagamento($this->agendamento('Do outro', $outro), PaymentStatus::Paid);

        foreach (['dono', 'gerente', 'recepcao'] as $perfil) {
            $this->atuarComo($perfil);
            $this->getJson("/api/clientes/{$this->cliente->id}/extrato")->assertOk()
                ->assertJsonCount(1, 'data')->assertJsonPath('data.0.titulo', 'Corte')
                ->assertJsonPath('resumo.pago', '50.00');
        }
    }

    public function test_barbeiro_cliente_e_outro_tenant_nao_acessam_o_extrato_pelo_painel(): void
    {
        $outro = Cliente::factory()->create();

        $this->atuarComo('barbeiro');
        $this->getJson("/api/clientes/{$this->cliente->id}/extrato")->assertForbidden();

        // Um cliente não lê o extrato de outro pela rota do painel.
        Sanctum::actingAs($this->cliente);
        $this->getJson("/api/clientes/{$outro->id}/extrato")->assertForbidden();

        // Cliente de outra barbearia: 404 (o binding respeita o tenant).
        $outroTenant = $this->criarTenant('outra', 'outra');
        $alheio = app(CurrentTenant::class)->run($outroTenant, fn () => Cliente::factory()->create());
        $this->atuarComoDono();
        $this->getJson("/api/clientes/{$alheio->id}/extrato")->assertNotFound();
    }

    /* ------------------------------ backfill ------------------------------ */

    public function test_backfill_recupera_cobrancas_antigas_da_assinatura(): void
    {
        $sub = $this->assinatura();
        Http::fake(fn (Request $r) => str_contains($r->url(), "/subscriptions/{$sub->provider_subscription_id}/payments")
            ? Http::response(['hasMore' => false, 'data' => [
                ['id' => 'pay_a', 'value' => 89.90, 'status' => 'RECEIVED', 'billingType' => 'CREDIT_CARD', 'dueDate' => '2026-07-05', 'paymentDate' => '2026-07-05'],
                ['id' => 'pay_b', 'value' => 89.90, 'status' => 'CONFIRMED', 'billingType' => 'CREDIT_CARD', 'dueDate' => '2026-08-05', 'confirmedDate' => '2026-08-05'],
                ['id' => 'pay_c', 'value' => 89.90, 'status' => 'PENDING', 'billingType' => 'CREDIT_CARD', 'dueDate' => '2026-10-05'],
            ]])
            : Http::response(['errors' => [['code' => 'not_mocked']]], 404));

        $this->artisan('memberships:sync-charges')->assertSuccessful();
        $this->artisan('memberships:sync-charges')->assertSuccessful(); // idempotente

        $this->assertSame(3, AssinaturaCobranca::count());
        $this->assertSame(2, AssinaturaCobranca::where('status', 'paid')->count());
        Http::assertSent(fn (Request $r) => $r->method() === 'GET');
        Http::assertNotSent(fn (Request $r) => $r->method() !== 'GET'); // só leitura no provider

        $this->getJson('/api/cliente/extrato?tipo=assinatura')->assertOk()
            ->assertJsonCount(3, 'data')
            ->assertJsonPath('resumo.emAberto.quantidade', 1);
    }
}
