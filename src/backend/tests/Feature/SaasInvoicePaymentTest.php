<?php

namespace Tests\Feature;

use App\Enums\SaasBillingType;
use App\Enums\SaasInvoiceStatus;
use App\Enums\SaasSubscriptionStatus;
use App\Enums\UserType;
use App\Models\SaasBillingProfile;
use App\Models\SaasInvoice;
use App\Models\SaasInvoiceEvent;
use App\Models\SaasPlan;
use App\Models\SaasSubscription;
use App\Models\User;
use App\Support\CurrentTenant;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Http\Client\Request;
use Illuminate\Support\Facades\Cache;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Http;
use Laravel\Sanctum\Sanctum;
use Tests\TestCase;

/**
 * Pagar UMA fatura SaaS em aberto por PIX, boleto ou cartão, qualquer que seja
 * a forma da emissão, na MESMA cobrança do Asaas (PUT /payments/{id}). Cobre:
 * meio diferente do emitido, preferência da assinatura intacta, forma
 * efetivamente paga só pelo provider (nos dois painéis), cartão aprovado/
 * recusado/pendente/timeout, clique concorrente, webhook duplicado,
 * permissões/isolamento e registros antigos sem forma conhecida.
 */
class SaasInvoicePaymentTest extends TestCase
{
    use RefreshDatabase;

    private const CARTAO = [
        'number' => '4111 1111 1111 1111', 'holderName' => 'DONO TESTE',
        'expiryMonth' => '12', 'expiryYear' => '2031', 'ccv' => '123',
    ];

    private SaasSubscription $sub;

    /** billingType atual da cobrança fake no "Asaas". */
    private string $remoto = 'PIX';

    private string $statusRemoto = 'PENDING';

    protected function setUp(): void
    {
        parent::setUp();
        config()->set('saas_billing.provider', 'asaas');
        config()->set('saas_billing.asaas.environment', 'sandbox');
        config()->set('saas_billing.asaas.api_key', 'PLAT_KEY');
        config()->set('saas_billing.asaas.webhook_token', 'SAASWH');

        $plano = SaasPlan::create([
            'nome' => 'Pro', 'slug' => 'pro-'.uniqid(), 'preco' => '129.90', 'billing_interval' => 'monthly',
            'trial_days' => 0, 'allow_custom_whatsapp' => false, 'allow_online_payments' => true, 'features' => [], 'ativo' => true,
        ]);
        $this->sub = SaasSubscription::create([
            'tenant_id' => $this->tenant->id, 'saas_plan_id' => $plano->id, 'provider' => 'asaas',
            'provider_subscription_id' => 'sub_1', 'status' => SaasSubscriptionStatus::PastDue,
            'current_period_end' => now()->subDay(), 'grace_period_ends_at' => now()->addDays(3),
        ]);
        SaasBillingProfile::create([
            'tenant_id' => $this->tenant->id, 'provider' => 'asaas', 'provider_customer_id' => 'cus_1',
            'billing_type' => SaasBillingType::CreditCard, 'card_token' => 'tok_salvo', 'card_brand' => 'VISA', 'card_last4' => '1111',
            'billing_name' => 'Dono', 'billing_email' => 'dono@x.com', 'billing_cpf_cnpj' => '52998224725',
            'billing_postal_code' => '30130000', 'billing_address_number' => '10', 'billing_phone' => '31999998888',
        ]);
    }

    private function fatura(string $emitida = 'PIX', array $o = [], ?SaasSubscription $sub = null): SaasInvoice
    {
        $sub ??= $this->sub;
        $this->remoto = $emitida;

        return SaasInvoice::create(array_merge([
            'tenant_id' => $sub->tenant_id, 'saas_subscription_id' => $sub->id, 'provider' => 'asaas',
            'provider_payment_id' => 'pay_1', 'amount' => '129.90', 'status' => 'expired',
            'due_at' => now()->subDays(4)->startOfDay(), 'issued_billing_type' => $emitida, 'billing_type' => $emitida,
        ], $o));
    }

    /**
     * Asaas fake com estado: PUT troca o billingType; GET reflete. Rotas extras
     * por "MÉTODO /caminho".
     *
     * @param  array<string, mixed>  $extras
     */
    private function asaas(array $extras = []): void
    {
        Http::fake(function (Request $req) use ($extras) {
            $path = preg_replace('~^/api/v3~', '', (string) parse_url($req->url(), PHP_URL_PATH));
            $chave = $req->method().' '.$path;
            if (array_key_exists($chave, $extras)) {
                $r = $extras[$chave];

                if ($r instanceof \Closure) {
                    return $r($req);
                }

                return is_array($r) ? Http::response($r, 200) : $r;
            }
            $cobranca = fn () => ['id' => 'pay_1', 'status' => $this->statusRemoto, 'billingType' => $this->remoto, 'value' => 129.90, 'dueDate' => now()->subDays(4)->toDateString()];

            return match ($chave) {
                'GET /payments/pay_1' => Http::response($cobranca(), 200),
                'PUT /payments/pay_1' => (function () use ($req, $cobranca) {
                    $this->remoto = $req['billingType'];

                    return Http::response($cobranca(), 200);
                })(),
                'GET /payments/pay_1/pixQrCode' => in_array($this->remoto, ['PIX', 'BOLETO', 'UNDEFINED'], true)
                    ? Http::response(['encodedImage' => 'iVBOR', 'payload' => 'PIXCOPIA', 'expirationDate' => '2031-01-01 23:59:59'], 200)
                    : Http::response(['errors' => [['code' => 'invalid_billingType']]], 400),
                'GET /payments/pay_1/identificationField' => in_array($this->remoto, ['BOLETO', 'UNDEFINED'], true)
                    ? Http::response(['identificationField' => '34191.LINHA', 'barCode' => '3419'], 200)
                    : Http::response(['errors' => [['code' => 'invalid_billingType']]], 400),
                default => Http::response(['errors' => [['code' => 'not_mocked', 'description' => $chave]]], 404),
            };
        });
    }

    private function enviadas(string $metodo, string $caminho): int
    {
        return Http::recorded(fn (Request $r) => $r->method() === $metodo
            && preg_replace('~^/api/v3~', '', (string) parse_url($r->url(), PHP_URL_PATH)) === $caminho)->count();
    }

    private function eventos(SaasInvoice $f): array
    {
        return SaasInvoiceEvent::where('saas_invoice_id', $f->id)->orderBy('created_at')->orderBy('id')->pluck('type')->all();
    }

    private function comoAdminPlataforma(): User
    {
        $admin = new User;
        $admin->forceFill([
            'name' => 'Admin', 'email' => 'admin'.uniqid().'@plataforma.com', 'password' => 'senha1234',
            'user_type' => UserType::PlatformAdmin, 'tenant_id' => null,
        ]);
        $admin->saveQuietly();
        Sanctum::actingAs($admin);
        app(CurrentTenant::class)->forget();

        return $admin;
    }

    private function webhook(array $payload)
    {
        return $this->postJson('/api/webhooks/saas-billing/asaas', $payload, ['asaas-access-token' => 'SAASWH']);
    }

    /* ----------------------- meio diferente da emissão ----------------------- */

    public function test_pix_em_fatura_emitida_no_cartao_troca_so_esta_cobranca_e_preserva_obrigacao(): void
    {
        $f = $this->fatura('CREDIT_CARD');
        $this->asaas();
        $this->atuarComoDono();

        $this->postJson("/api/billing/invoices/{$f->id}/pay", ['method' => 'PIX'])->assertOk()
            ->assertJsonPath('state', 'ready')
            ->assertJsonPath('instructions.pix.copyPaste', 'PIXCOPIA')
            ->assertJsonPath('invoice.issuedMethod', 'CREDIT_CARD')
            ->assertJsonPath('invoice.availableMethod', 'PIX')
            ->assertJsonPath('invoice.paidMethod', null);

        Http::assertSent(fn (Request $r) => $r->method() === 'PUT' && str_ends_with($r->url(), '/payments/pay_1') && $r['billingType'] === 'PIX');
        // Mesma obrigação: uma fatura, mesmo valor/vencimento; nada de cobrança nova.
        $this->assertSame(1, SaasInvoice::count());
        $f->refresh();
        $this->assertSame('129.90', $f->amount);
        $this->assertSame(now()->subDays(4)->toDateString(), $f->due_at->toDateString());
        $this->assertSame(0, $this->enviadas('POST', '/payments'));
        // Preferência da assinatura intacta (local e remota).
        $this->assertSame(SaasBillingType::CreditCard, SaasBillingProfile::first()->billing_type);
        $this->assertSame(0, Http::recorded(fn (Request $r) => str_contains($r->url(), '/subscriptions'))->count());
        $this->assertSame(['method_changed'], $this->eventos($f));
    }

    public function test_boleto_em_fatura_pix_e_pix_em_fatura_boleto_sem_troca_desnecessaria(): void
    {
        $f = $this->fatura('PIX');
        $this->asaas();
        $this->atuarComoDono();

        $this->postJson("/api/billing/invoices/{$f->id}/pay", ['method' => 'BOLETO'])->assertOk()
            ->assertJsonPath('instructions.boleto.digitableLine', '34191.LINHA')
            // Boleto do Asaas é híbrido: o PIX continua disponível na mesma cobrança.
            ->assertJsonPath('instructions.pix.copyPaste', 'PIXCOPIA');
        $this->assertSame(1, $this->enviadas('PUT', '/payments/pay_1'));

        // Agora a cobrança é BOLETO: escolher PIX não precisa trocar nada.
        $this->postJson("/api/billing/invoices/{$f->id}/pay", ['method' => 'PIX'])->assertOk()->assertJsonPath('state', 'ready');
        $this->assertSame(1, $this->enviadas('PUT', '/payments/pay_1'));
    }

    /* -------------------------------- cartão -------------------------------- */

    public function test_cartao_salvo_aprovado_em_fatura_pix_reativa_e_registra_forma_paga_do_provider(): void
    {
        $f = $this->fatura('PIX');
        $this->asaas([
            'POST /payments/pay_1/payWithCreditCard' => function (Request $r) {
                $this->statusRemoto = 'CONFIRMED';

                return Http::response(['id' => 'pay_1', 'status' => 'CONFIRMED', 'billingType' => 'CREDIT_CARD',
                    'confirmedDate' => now()->toDateString(), 'creditCard' => ['creditCardNumber' => '1111', 'creditCardBrand' => 'VISA']], 200);
            },
        ]);
        $this->atuarComoDono();

        $this->postJson("/api/billing/invoices/{$f->id}/pay", ['method' => 'CREDIT_CARD', 'consent' => true])->assertOk()
            ->assertJsonPath('state', 'paid')
            ->assertJsonPath('invoice.paidMethod', 'CREDIT_CARD')
            ->assertJsonPath('invoice.paidCard.brand', 'VISA')
            ->assertJsonPath('invoice.paidCard.last4', '1111')
            ->assertJsonPath('invoice.issuedMethod', 'PIX');

        Http::assertSent(fn (Request $r) => str_ends_with($r->url(), '/payWithCreditCard') && $r['creditCardToken'] === 'tok_salvo');
        $this->assertSame(SaasSubscriptionStatus::Active, $this->sub->refresh()->status);
        $this->assertSame(['method_changed', 'card_attempt', 'payment_confirmed'], $this->eventos($f));
        $this->assertSame(SaasBillingType::CreditCard, SaasBillingProfile::first()->billing_type);
    }

    public function test_cartao_novo_paga_so_esta_fatura_sem_guardar_cartao_e_exige_consentimento(): void
    {
        $f = $this->fatura('CREDIT_CARD');
        $this->asaas([
            'POST /payments/pay_1/payWithCreditCard' => Http::response(['id' => 'pay_1', 'status' => 'CONFIRMED', 'billingType' => 'CREDIT_CARD',
                'creditCard' => ['creditCardNumber' => '4444', 'creditCardBrand' => 'MASTERCARD']], 200),
        ]);
        $this->atuarComoDono();

        $this->postJson("/api/billing/invoices/{$f->id}/pay", ['method' => 'CREDIT_CARD', 'card' => self::CARTAO])
            ->assertStatus(422);
        $this->assertSame(0, $this->enviadas('POST', '/payments/pay_1/payWithCreditCard'));

        $resp = $this->postJson("/api/billing/invoices/{$f->id}/pay", ['method' => 'CREDIT_CARD', 'consent' => true, 'card' => self::CARTAO])
            ->assertOk()->assertJsonPath('state', 'paid')->assertJsonPath('invoice.paidCard.last4', '4444');

        Http::assertSent(fn (Request $r) => str_ends_with($r->url(), '/payWithCreditCard')
            && $r['creditCard']['number'] === '4111111111111111' && $r['creditCardHolderInfo']['cpfCnpj'] === '52998224725'
            && ! isset($r['creditCardToken']));
        // Cartão avulso não vira o cartão da assinatura nem fica salvo.
        $perfil = SaasBillingProfile::first();
        $this->assertSame('tok_salvo', $perfil->card_token);
        $this->assertSame('1111', $perfil->card_last4);
        foreach ([$resp->getContent(), json_encode(DB::table('saas_invoice_events')->get()), json_encode(DB::table('saas_billing_audit_logs')->get()), json_encode(DB::table('saas_invoices')->get())] as $texto) {
            $this->assertStringNotContainsString('4111111111111111', (string) $texto);
            $this->assertStringNotContainsString('tok_salvo', (string) $texto);
        }
    }

    public function test_cartao_recusado_restaura_a_forma_anterior_e_mantem_restricao(): void
    {
        $f = $this->fatura('PIX');
        $this->asaas([
            'POST /payments/pay_1/payWithCreditCard' => Http::response(['errors' => [['code' => 'invalid_creditCard', 'description' => 'Transação não autorizada']]], 400),
        ]);
        $this->atuarComoDono();

        $this->postJson("/api/billing/invoices/{$f->id}/pay", ['method' => 'CREDIT_CARD', 'consent' => true])->assertOk()
            ->assertJsonPath('state', 'failed')
            ->assertJsonPath('invoice.availableMethod', 'PIX')
            ->assertJsonPath('invoice.cardCharge', 'failed');

        $this->assertSame('PIX', $this->remoto, 'a cobrança voltou a aceitar PIX');
        $this->assertSame(SaasInvoiceStatus::Expired, $f->refresh()->status);
        $this->assertSame(SaasSubscriptionStatus::PastDue, $this->sub->refresh()->status);
        $this->assertSame(['method_changed', 'card_attempt', 'card_refused', 'method_restored'], $this->eventos($f));

        // A opção anterior segue utilizável.
        $this->postJson("/api/billing/invoices/{$f->id}/pay", ['method' => 'PIX'])->assertOk()->assertJsonPath('instructions.pix.copyPaste', 'PIXCOPIA');
    }

    public function test_cartao_em_analise_fica_em_verificacao_e_bloqueia_outras_operacoes(): void
    {
        $f = $this->fatura('CREDIT_CARD');
        $this->asaas([
            'POST /payments/pay_1/payWithCreditCard' => function () {
                $this->statusRemoto = 'AWAITING_RISK_ANALYSIS';

                return Http::response(['id' => 'pay_1', 'status' => 'AWAITING_RISK_ANALYSIS', 'billingType' => 'CREDIT_CARD'], 200);
            },
        ]);
        $this->atuarComoDono();

        $this->postJson("/api/billing/invoices/{$f->id}/pay", ['method' => 'CREDIT_CARD', 'consent' => true])->assertOk()
            ->assertJsonPath('state', 'verifying')->assertJsonPath('invoice.status', 'expired');

        // Nem nova tentativa, nem troca de forma enquanto o provider analisa.
        $this->postJson("/api/billing/invoices/{$f->id}/pay", ['method' => 'CREDIT_CARD', 'consent' => true])->assertJsonPath('state', 'verifying');
        $this->postJson("/api/billing/invoices/{$f->id}/pay", ['method' => 'PIX'])->assertJsonPath('state', 'verifying');
        $this->assertSame(1, $this->enviadas('POST', '/payments/pay_1/payWithCreditCard'));
        $this->assertSame(0, $this->enviadas('PUT', '/payments/pay_1'));
    }

    public function test_timeout_no_cartao_consulta_antes_e_nao_cobra_duas_vezes(): void
    {
        $f = $this->fatura('CREDIT_CARD');
        $this->asaas([
            'POST /payments/pay_1/payWithCreditCard' => function () {
                $this->statusRemoto = 'RECEIVED'; // o provider cobrou, mas a resposta não chegou

                return Http::failedConnection();
            },
        ]);
        $this->atuarComoDono();

        $this->postJson("/api/billing/invoices/{$f->id}/pay", ['method' => 'CREDIT_CARD', 'consent' => true])->assertOk()->assertJsonPath('state', 'verifying');
        $this->assertSame(SaasInvoiceStatus::Expired, $f->refresh()->status, 'incerteza não libera');

        $this->postJson("/api/billing/invoices/{$f->id}/pay", ['method' => 'CREDIT_CARD', 'consent' => true])->assertOk()->assertJsonPath('state', 'paid');
        $this->assertSame(1, $this->enviadas('POST', '/payments/pay_1/payWithCreditCard'));
    }

    public function test_tentativa_incerta_sem_cobranca_libera_depois_da_janela(): void
    {
        $f = $this->fatura('CREDIT_CARD', ['card_charge_state' => 'verifying', 'card_charge_attempted_at' => now()->subMinutes(15)]);
        $this->asaas(['POST /payments/pay_1/payWithCreditCard' => Http::response(['id' => 'pay_1', 'status' => 'CONFIRMED', 'billingType' => 'CREDIT_CARD'], 200)]);
        $this->atuarComoDono();

        $this->postJson("/api/billing/invoices/{$f->id}/pay", ['method' => 'CREDIT_CARD', 'consent' => true])->assertOk()->assertJsonPath('state', 'paid');
        $this->assertSame(1, $this->enviadas('POST', '/payments/pay_1/payWithCreditCard'));
    }

    /* ------------------------- falhas na troca de meio ------------------------- */

    public function test_falha_ou_timeout_na_troca_mantem_a_forma_anterior(): void
    {
        $f = $this->fatura('CREDIT_CARD');
        $this->asaas(['PUT /payments/pay_1' => Http::response(['errors' => [['code' => 'invalid_action']]], 400)]);
        $this->atuarComoDono();

        $this->postJson("/api/billing/invoices/{$f->id}/pay", ['method' => 'BOLETO'])->assertStatus(422);
        $this->assertSame('CREDIT_CARD', $f->refresh()->billing_type);

        $this->asaas(['PUT /payments/pay_1' => fn () => Http::failedConnection()]);
        $this->postJson("/api/billing/invoices/{$f->id}/pay", ['method' => 'BOLETO'])->assertStatus(503);
        $this->assertSame(['method_change_failed', 'method_change_uncertain'], $this->eventos($f));
        $this->assertSame(1, SaasInvoice::count());
    }

    /* ----------------------- concorrência e estados finais ----------------------- */

    public function test_clique_concorrente_e_fatura_encerrada_sao_bloqueados(): void
    {
        $f = $this->fatura('PIX');
        $this->asaas();
        $this->atuarComoDono();
        $lock = Cache::lock('saas-invoice-pay:'.$f->id, 120);
        $lock->get();
        $this->postJson("/api/billing/invoices/{$f->id}/pay", ['method' => 'PIX'])->assertStatus(409);
        $lock->release();
        $this->assertCount(0, Http::recorded());

        foreach (['paid' => 'já foi paga', 'cancelled' => 'cancelada', 'refunded' => 'estornada'] as $status => $texto) {
            $f->update(['status' => $status]);
            $this->postJson("/api/billing/invoices/{$f->id}/pay", ['method' => 'PIX'])->assertStatus(422)
                ->assertJsonFragment(['message' => match ($status) {
                    'paid' => 'Esta fatura já foi paga.',
                    'cancelled' => 'Esta fatura foi cancelada.',
                    default => 'Esta fatura foi estornada.',
                }]);
        }
        $this->assertCount(0, Http::recorded());
    }

    public function test_webhooks_duplicados_e_fora_de_ordem_nao_duplicam_historico(): void
    {
        $f = $this->fatura('CREDIT_CARD', ['status' => 'pending']);
        $pagamento = ['id' => 'pay_1', 'subscription' => 'sub_1', 'value' => 129.90, 'billingType' => 'CREDIT_CARD'];

        $recusa = ['id' => 'evt_r', 'event' => 'PAYMENT_CREDIT_CARD_CAPTURE_REFUSED', 'payment' => $pagamento + ['status' => 'PENDING']];
        $this->webhook($recusa)->assertOk();
        $this->webhook($recusa)->assertOk();

        $pago = ['id' => 'evt_p', 'event' => 'PAYMENT_RECEIVED', 'payment' => ['billingType' => 'PIX', 'status' => 'RECEIVED', 'paymentDate' => now()->toDateString()] + $pagamento];
        $this->webhook($pago)->assertOk();
        $this->webhook($pago)->assertOk();
        $this->webhook(['id' => 'evt_o', 'event' => 'PAYMENT_OVERDUE', 'payment' => $pagamento + ['status' => 'OVERDUE']])->assertOk();

        $this->assertSame(['card_refused', 'payment_confirmed'], $this->eventos($f));
        $f->refresh();
        $this->assertSame(SaasInvoiceStatus::Paid, $f->status);
        $this->assertSame('PIX', $f->paid_billing_type, 'forma paga vem do provider, não da emissão');
        $this->assertSame('CREDIT_CARD', $f->issued_billing_type);
    }

    /* --------------------------- os dois painéis --------------------------- */

    public function test_meio_efetivamente_pago_aparece_no_painel_do_dono_e_da_plataforma(): void
    {
        $this->fatura('BOLETO', ['status' => 'paid', 'paid_at' => now(), 'paid_billing_type' => 'PIX']);
        $antiga = $this->fatura('PIX', ['provider_payment_id' => 'pay_antiga', 'status' => 'paid', 'paid_at' => now()->subMonth(),
            'issued_billing_type' => null, 'billing_type' => null, 'paid_billing_type' => null]);

        $this->atuarComoDono();
        $dono = collect($this->getJson('/api/billing/invoices')->assertOk()->json('data'))->keyBy('id');
        $this->assertSame('PIX', $dono->first(fn ($i) => $i['id'] !== $antiga->id)['paidMethod']);
        $this->assertSame('BOLETO', $dono->first(fn ($i) => $i['id'] !== $antiga->id)['issuedMethod']);
        // Registro antigo: nada inventado.
        $this->assertNull($dono[$antiga->id]['paidMethod']);
        $this->assertNull($dono[$antiga->id]['issuedMethod']);

        $this->comoAdminPlataforma();
        $plataforma = collect($this->getJson('/api/platform/saas-invoices')->assertOk()->json('data'))->keyBy('id');
        $this->assertSame('PIX', $plataforma->first(fn ($i) => $i['id'] !== $antiga->id)['paidMethod']);
        $this->assertNull($plataforma[$antiga->id]['paidMethod']);
    }

    public function test_admin_da_plataforma_disponibiliza_pix_ou_boleto_mas_nao_cobra_cartao(): void
    {
        $f = $this->fatura('CREDIT_CARD');
        $this->asaas();
        $admin = $this->comoAdminPlataforma();

        $this->postJson("/api/platform/saas-invoices/{$f->id}/payment-method", ['method' => 'BOLETO'])->assertOk()
            ->assertJsonPath('instructions.boleto.digitableLine', '34191.LINHA')
            ->assertJsonPath('invoice.availableMethod', 'BOLETO');
        $this->postJson("/api/platform/saas-invoices/{$f->id}/payment-method", ['method' => 'CREDIT_CARD'])->assertStatus(422);

        $evento = SaasInvoiceEvent::where('saas_invoice_id', $f->id)->where('type', 'method_changed')->first();
        $this->assertSame('platform_admin', $evento->actor_type);
        $this->assertSame((string) $admin->id, $evento->actor_id);
        $this->getJson("/api/platform/saas-invoices/{$f->id}")->assertOk()->assertJsonPath('history.0.type', 'method_changed');
        $this->assertSame(SaasBillingType::CreditCard, SaasBillingProfile::first()->billing_type);
    }

    /* ------------------------ permissões e isolamento ------------------------ */

    public function test_so_o_dono_paga_e_cada_barbearia_ve_so_as_suas_faturas(): void
    {
        $f = $this->fatura('PIX');
        $this->asaas();

        $this->atuarComo('gerente');
        $this->postJson("/api/billing/invoices/{$f->id}/pay", ['method' => 'PIX'])->assertForbidden();

        // Fatura de outra barbearia: 404 para o dono daqui.
        $outro = $this->criarTenant('outra', 'outra');
        $planoOutro = SaasPlan::first();
        $subOutro = SaasSubscription::create(['tenant_id' => $outro->id, 'saas_plan_id' => $planoOutro->id, 'provider' => 'asaas', 'status' => SaasSubscriptionStatus::Active]);
        $alheia = SaasInvoice::create([
            'tenant_id' => $outro->id, 'saas_subscription_id' => $subOutro->id, 'provider' => 'asaas',
            'provider_payment_id' => 'pay_outra', 'amount' => '99.00', 'status' => 'pending', 'billing_type' => 'PIX',
        ]);
        $this->atuarComoDono();
        $this->postJson("/api/billing/invoices/{$alheia->id}/pay", ['method' => 'PIX'])->assertNotFound();
        $this->getJson("/api/billing/invoices/{$alheia->id}")->assertNotFound();

        // Usuário de barbearia não usa a rota da plataforma.
        $this->postJson("/api/platform/saas-invoices/{$f->id}/payment-method", ['method' => 'PIX'])->assertStatus(403);
        $this->assertCount(0, Http::recorded());
    }

    public function test_registro_antigo_sem_forma_conhecida_oferece_as_opcoes_sem_inventar(): void
    {
        $f = $this->fatura('UNDEFINED', ['issued_billing_type' => null, 'billing_type' => null]);
        $this->asaas();
        $this->atuarComoDono();

        $detalhe = $this->getJson("/api/billing/invoices/{$f->id}")->assertOk();
        $detalhe->assertJsonPath('issuedMethod', null)->assertJsonPath('paidMethod', null);
        // A consulta ao provider revela a forma disponível (qualquer) — não a de emissão.
        $this->assertSame('UNDEFINED', $f->refresh()->billing_type);
        $this->assertNull($f->issued_billing_type);
        $detalhe->assertJsonPath('instructions.pix.copyPaste', 'PIXCOPIA')->assertJsonPath('instructions.boleto.digitableLine', '34191.LINHA');
    }
}
