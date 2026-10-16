<?php

namespace Tests\Feature;

use App\Mail\MembershipPlanChangedMail;
use App\Mail\MembershipWelcomeMail;
use App\Models\Assinatura;
use App\Models\Cliente;
use App\Models\CustomerCard;
use App\Models\PaymentAccount;
use App\Models\Plano;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Http\Client\Request;
use Illuminate\Support\Facades\Http;
use Illuminate\Support\Facades\Mail;
use Laravel\Sanctum\Sanctum;
use Tests\TestCase;

class MembershipRecurringBillingTest extends TestCase
{
    use RefreshDatabase;

    private Cliente $cliente;

    private Plano $plano;

    protected function setUp(): void
    {
        parent::setUp();
        config()->set('payments.asaas.environment', 'sandbox');
        config()->set('payments.asaas.api_key', 'sandbox-key');
        config()->set('payments.asaas.webhook_token', 'webhook-key');
        // Venda de planos é recurso do plano da plataforma (pagamento online).
        $this->planoSaas();

        PaymentAccount::create([
            'provider' => 'asaas',
            'access_token' => 'sandbox-key',
            'status' => 'active',
            'credit_card_enabled' => true,
        ]);
        $this->cliente = Cliente::factory()->create([
            'nome' => 'Thiago Prado',
            'email' => 'thiago@example.com',
            'telefone' => '(31) 99999-9999',
            'cpf' => '52998224725',
        ]);
        $this->plano = Plano::create([
            'nome' => 'Plano Ouro',
            'preco_mensal' => '89.90',
            'ciclo' => 'mensal',
        ]);
        Sanctum::actingAs($this->cliente);
    }

    /** @return array<string, mixed> */
    private function payload(): array
    {
        return [
            'planoId' => $this->plano->id,
            // Cartão oficial de aprovação do Asaas Sandbox (não passa no Luhn).
            'number' => '4444444444444444',
            'holderName' => 'THIAGO PRADO',
            'expiryMonth' => 5,
            'expiryYear' => 2030,
            'ccv' => '318',
            'postalCode' => '30140071',
            'addressNumber' => '100',
        ];
    }

    private function fakeAsaas(bool $refuseSubscription = false, bool $refusePlanUpdate = false): void
    {
        Http::fake(function (Request $request) use ($refuseSubscription, $refusePlanUpdate) {
            if ($request->method() === 'POST' && str_ends_with($request->url(), '/customers')) {
                return Http::response(['id' => 'cus_membership'], 200);
            }
            if ($request->method() === 'PUT' && str_ends_with($request->url(), '/customers/cus_membership')) {
                return Http::response(['id' => 'cus_membership'], 200);
            }
            if ($request->method() === 'POST' && str_ends_with($request->url(), '/creditCard/tokenizeCreditCard')) {
                return Http::response(['creditCardToken' => 'token-seguro-123'], 200);
            }
            if ($request->method() === 'GET' && str_contains($request->url(), '/subscriptions?')) {
                return Http::response(['data' => []], 200);
            }
            if ($request->method() === 'POST' && str_ends_with($request->url(), '/subscriptions')) {
                if ($refuseSubscription) {
                    return Http::response(['errors' => [['description' => 'Valor abaixo do mínimo.']]], 400);
                }

                return Http::response([
                    'id' => 'sub_membership_1',
                    'status' => 'ACTIVE',
                    'nextDueDate' => now()->toDateString(),
                ], 200);
            }
            if ($request->method() === 'PUT' && str_ends_with($request->url(), '/subscriptions/sub_membership_1')) {
                if ($refusePlanUpdate) {
                    return Http::response(['errors' => [['description' => 'Assinatura bloqueada.']]], 400);
                }

                return Http::response(['id' => 'sub_membership_1', 'status' => 'ACTIVE'], 200);
            }
            if ($request->method() === 'PUT' && str_ends_with($request->url(), '/subscriptions/sub_membership_1/creditCard')) {
                return Http::response(['id' => 'sub_membership_1', 'status' => 'ACTIVE'], 200);
            }
            if ($request->method() === 'DELETE' && str_ends_with($request->url(), '/subscriptions/sub_membership_1')) {
                return Http::response(['deleted' => true], 200);
            }

            return Http::response([], 404);
        });
    }

    public function test_checkout_cria_assinatura_recorrente_credit_card_e_tokeniza_cartao(): void
    {
        $this->fakeAsaas();

        $response = $this->postJson('/api/assinantes', $this->payload())
            ->assertCreated()
            ->assertJsonPath('status', 'ativo')
            ->assertJsonPath('paymentMethod.lastFour', '4444');

        $subscription = Assinatura::find($response->json('id'));
        $this->assertSame('sub_membership_1', $subscription->provider_subscription_id);
        $this->assertSame($this->plano->id, $this->cliente->fresh()->plano_id);
        $card = CustomerCard::find($subscription->customer_card_id);
        $this->assertSame('4444', $card->last_four);
        $this->assertSame('Visa', $card->brand);
        $this->assertNotSame('token-seguro-123', $card->getRawOriginal('provider_token'));

        Http::assertSent(fn (Request $request) => $request->method() === 'POST'
            && str_ends_with($request->url(), '/subscriptions')
            && $request['billingType'] === 'CREDIT_CARD'
            && $request['cycle'] === 'MONTHLY'
            && $request['value'] === 89.9
            && $request['creditCardToken'] === 'token-seguro-123'
            && $request['externalReference'] === "membership:{$this->tenant->id}:{$this->cliente->id}"
        );
    }

    public function test_retry_do_checkout_nao_duplica_assinatura_remota(): void
    {
        $this->fakeAsaas();

        $this->postJson('/api/assinantes', $this->payload())->assertCreated();
        $this->postJson('/api/assinantes', $this->payload())->assertCreated();

        $this->assertSame(1, Assinatura::where('cliente_id', $this->cliente->id)->count());
        $this->assertSame(1, CustomerCard::where('cliente_id', $this->cliente->id)->count());
        Http::assertSentCount(4); // customer + busca + tokenização + assinatura
    }

    public function test_troca_inadimplente_recusada_antes_http_libera_apenas_sua_intencao(): void
    {
        $this->fakeAsaas();
        $id = $this->postJson('/api/assinantes', $this->payload())->assertCreated()->json('id');
        Assinatura::findOrFail($id)->update(['status' => 'inadimplente']);
        $outro = Plano::create(['nome' => 'Outro plano', 'preco_mensal' => 120, 'ciclo' => 'mensal']);
        $this->postJson('/api/assinantes', ['planoId' => $outro->id, 'cardId' => Assinatura::findOrFail($id)->customer_card_id])
            ->assertUnprocessable()->assertJsonPath('errors.subscription.0', 'Regularize a assinatura atual antes de trocar de plano.');
        $this->assertNull($this->cliente->fresh()->membership_intent_token);
        $this->assertNull($this->cliente->fresh()->membership_intent_plano_id);
        Http::assertSentCount(4);
    }

    public function test_cliente_troca_plano_mantendo_a_assinatura_e_o_cartao_atual(): void
    {
        $this->fakeAsaas();
        $subscriptionId = $this->postJson('/api/assinantes', $this->payload())->assertCreated()->json('id');
        $subscription = Assinatura::findOrFail($subscriptionId);
        $newPlan = Plano::create([
            'nome' => 'Plano Diamante',
            'preco_mensal' => '129.90',
            'ciclo' => 'trimestral',
        ]);

        $this->postJson('/api/assinantes', [
            'planoId' => $newPlan->id,
            'cardId' => $subscription->customer_card_id,
        ])
            ->assertCreated()
            ->assertJsonPath('id', $subscriptionId)
            ->assertJsonPath('planoId', $newPlan->id)
            ->assertJsonPath('paymentMethod.id', $subscription->customer_card_id);

        $this->assertSame(1, Assinatura::where('cliente_id', $this->cliente->id)->count());
        $this->assertSame(1, CustomerCard::where('cliente_id', $this->cliente->id)->count());
        $this->assertSame($newPlan->id, $this->cliente->fresh()->plano_id);
        $this->assertSame('129.90', Assinatura::findOrFail($subscriptionId)->contracted_price);
        $this->assertSame('trimestral', Assinatura::findOrFail($subscriptionId)->billing_cycle);

        Http::assertSent(fn (Request $request) => $request->method() === 'PUT'
            && str_ends_with($request->url(), '/subscriptions/sub_membership_1')
            && $request['value'] === 129.9
            && $request['cycle'] === 'QUARTERLY'
            && $request['updatePendingPayments'] === false
        );
        Http::assertNotSent(fn (Request $request) => $request->method() === 'PUT'
            && str_ends_with($request->url(), '/subscriptions/sub_membership_1/creditCard')
        );
    }

    public function test_cliente_pode_trocar_plano_usando_um_novo_cartao(): void
    {
        $this->fakeAsaas();
        $subscriptionId = $this->postJson('/api/assinantes', $this->payload())->assertCreated()->json('id');
        $newPlan = Plano::create([
            'nome' => 'Plano Diamante',
            'preco_mensal' => '129.90',
            'ciclo' => 'mensal',
        ]);
        $newCardPayload = array_merge($this->payload(), [
            'planoId' => $newPlan->id,
            'number' => '5555555555554444',
        ]);

        $this->postJson('/api/assinantes', $newCardPayload)
            ->assertCreated()
            ->assertJsonPath('id', $subscriptionId)
            ->assertJsonPath('planoId', $newPlan->id)
            ->assertJsonPath('paymentMethod.lastFour', '4444');

        $subscription = Assinatura::findOrFail($subscriptionId);
        $this->assertSame(2, CustomerCard::where('cliente_id', $this->cliente->id)->count());
        $this->assertSame($newPlan->id, $subscription->plano_id);
        $this->assertNotNull($subscription->customer_card_id);
        Http::assertSent(fn (Request $request) => $request->method() === 'PUT'
            && str_ends_with($request->url(), '/subscriptions/sub_membership_1/creditCard')
            && $request['creditCardToken'] === 'token-seguro-123'
        );
    }

    public function test_falha_ao_criar_assinatura_nao_deixa_cartao_orfao(): void
    {
        $this->fakeAsaas(refuseSubscription: true);

        $this->postJson('/api/assinantes', $this->payload())
            ->assertUnprocessable()
            ->assertJsonPath('errors.subscription.0', 'Valor abaixo do mínimo.');

        $this->assertSame(0, CustomerCard::where('cliente_id', $this->cliente->id)->count());
        $this->assertSame(0, Assinatura::where('cliente_id', $this->cliente->id)->count());
    }

    public function test_cliente_cancela_recorrencia_no_provider_e_localmente(): void
    {
        $this->fakeAsaas();
        $id = $this->postJson('/api/assinantes', $this->payload())->json('id');

        $this->deleteJson("/api/assinantes/{$id}")->assertOk()->assertJsonPath('status', 'cancelado');

        $this->assertNull($this->cliente->fresh()->plano_id);
        $this->assertNotNull(Assinatura::find($id)->canceled_at);
        Http::assertSent(fn (Request $request) => $request->method() === 'DELETE' && str_ends_with($request->url(), '/subscriptions/sub_membership_1')
        );
    }

    public function test_webhook_de_cobranca_recorrente_reflete_inadimplencia_e_recuperacao(): void
    {
        $subscription = Assinatura::create([
            'cliente_id' => $this->cliente->id,
            'plano_id' => $this->plano->id,
            'status' => 'ativo',
            'provider' => 'asaas',
            'provider_subscription_id' => 'sub_membership_1',
            'next_due_date' => '2030-06-10',
            'proxima_cobranca' => '2030-06-10',
        ]);

        $headers = ['asaas-access-token' => 'webhook-key'];
        $this->postJson('/api/webhooks/payments/asaas', [
            'id' => 'evt_refused',
            'event' => 'PAYMENT_CREDIT_CARD_CAPTURE_REFUSED',
            'payment' => ['id' => 'pay_cycle_1', 'status' => 'PENDING', 'subscription' => 'sub_membership_1'],
        ], $headers)->assertOk();
        $this->assertSame('inadimplente', $subscription->fresh()->status);

        $this->postJson('/api/webhooks/payments/asaas', [
            'id' => 'evt_paid',
            'event' => 'PAYMENT_CONFIRMED',
            'payment' => ['id' => 'pay_cycle_1', 'status' => 'CONFIRMED', 'subscription' => 'sub_membership_1'],
        ], $headers)->assertOk();
        $this->assertSame('ativo', $subscription->fresh()->status);
        $this->assertSame('2030-06-10', $subscription->fresh()->next_due_date->toDateString());
    }

    public function test_cliente_nao_enxerga_cartao_de_outro_cliente(): void
    {
        $outro = Cliente::factory()->create();
        $card = CustomerCard::create([
            'cliente_id' => $outro->id,
            'payment_account_id' => PaymentAccount::first()->id,
            'provider' => 'asaas',
            'provider_token' => 'outro-token',
            'last_four' => '0001',
            'expiry_month' => 1,
            'expiry_year' => 2030,
            'holder_name' => $outro->nome,
        ]);

        $this->deleteJson("/api/cartoes/{$card->id}")->assertNotFound();
        $this->getJson('/api/cartoes')->assertOk()->assertJsonCount(0);
    }

    // ----- E-mails da assinatura ---------------------------------------------

    public function test_contratar_plano_envia_email_de_boas_vindas_ao_cliente(): void
    {
        Mail::fake();
        $this->fakeAsaas();
        $this->plano->itens()->create(['servico_nome' => 'Corte', 'quantidade' => 4]);
        $this->plano->itens()->create(['servico_nome' => 'Sobrancelha', 'quantidade' => null]);

        $this->postJson('/api/assinantes', $this->payload())->assertCreated();

        Mail::assertSent(MembershipWelcomeMail::class, 1);
        Mail::assertSent(MembershipWelcomeMail::class, function (MembershipWelcomeMail $mail) {
            return $mail->hasTo('thiago@example.com')
                && $mail->dados['plano'] === 'Plano Ouro'
                && $mail->dados['valor'] === 'R$ 89,90'
                && $mail->dados['periodicidade'] === 'por mês'
                && $mail->dados['itens'] === ['4× Corte', 'Sobrancelha ilimitado']
                && str_ends_with($mail->dados['url'], '/conta/assinaturas');
        });
        Mail::assertNotSent(MembershipPlanChangedMail::class);

        // O template renderiza com os dados reais (sem dados de cartão).
        $html = Mail::sent(MembershipWelcomeMail::class)->first()->render();
        $this->assertStringContainsString('Bem-vindo ao Plano Ouro', $html);
        $this->assertStringContainsString('R$ 89,90', $html);
        $this->assertStringContainsString('Sobrancelha ilimitado', $html);
        $this->assertStringNotContainsString('4444444444444444', $html);
    }

    public function test_retry_do_mesmo_plano_nao_reenvia_boas_vindas(): void
    {
        Mail::fake();
        $this->fakeAsaas();

        $this->postJson('/api/assinantes', $this->payload())->assertCreated();
        $this->postJson('/api/assinantes', $this->payload())->assertCreated();

        Mail::assertSent(MembershipWelcomeMail::class, 1);
        Mail::assertNotSent(MembershipPlanChangedMail::class);
    }

    public function test_trocar_plano_ativo_envia_email_com_plano_anterior_e_novo(): void
    {
        Mail::fake();
        $this->fakeAsaas();
        $subscriptionId = $this->postJson('/api/assinantes', $this->payload())->assertCreated()->json('id');
        $novo = Plano::create(['nome' => 'Plano Diamante', 'preco_mensal' => '129.90', 'ciclo' => 'trimestral']);

        $this->postJson('/api/assinantes', [
            'planoId' => $novo->id,
            'cardId' => Assinatura::findOrFail($subscriptionId)->customer_card_id,
        ])->assertCreated();

        // Boas-vindas só na contratação; a troca gera o aviso próprio.
        Mail::assertSent(MembershipWelcomeMail::class, 1);
        Mail::assertSent(MembershipPlanChangedMail::class, 1);
        Mail::assertSent(MembershipPlanChangedMail::class, function (MembershipPlanChangedMail $mail) {
            return $mail->hasTo('thiago@example.com')
                && $mail->dados['planoAnterior'] === 'Plano Ouro'
                && $mail->dados['plano'] === 'Plano Diamante'
                && $mail->dados['valor'] === 'R$ 129,90'
                && $mail->dados['periodicidade'] === 'a cada 3 meses';
        });

        $html = Mail::sent(MembershipPlanChangedMail::class)->first()->render();
        $this->assertStringContainsString('Plano Ouro', $html);
        $this->assertStringContainsString('Plano Diamante', $html);
        $this->assertStringContainsString('próxima cobrança', $html);
    }

    public function test_troca_de_plano_recusada_pelo_provider_nao_envia_email(): void
    {
        Mail::fake();
        $this->fakeAsaas(refusePlanUpdate: true);
        $subscriptionId = $this->postJson('/api/assinantes', $this->payload())->assertCreated()->json('id');
        $novo = Plano::create(['nome' => 'Plano Diamante', 'preco_mensal' => '129.90', 'ciclo' => 'mensal']);

        $this->postJson('/api/assinantes', [
            'planoId' => $novo->id,
            'cardId' => Assinatura::findOrFail($subscriptionId)->customer_card_id,
        ])->assertUnprocessable();

        $this->assertSame($this->plano->id, Assinatura::findOrFail($subscriptionId)->plano_id);
        Mail::assertNotSent(MembershipPlanChangedMail::class);
    }

    public function test_falha_ao_contratar_nao_envia_boas_vindas(): void
    {
        Mail::fake();
        $this->fakeAsaas(refuseSubscription: true);

        $this->postJson('/api/assinantes', $this->payload())->assertUnprocessable();

        Mail::assertNothingSent();
    }
}
