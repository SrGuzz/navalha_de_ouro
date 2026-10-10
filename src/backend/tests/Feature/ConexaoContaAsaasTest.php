<?php

namespace Tests\Feature;

use App\Enums\PaymentStatus;
use App\Models\Payment;
use App\Models\PaymentAccount;
use App\Models\Scopes\TenantScope;
use App\Support\CurrentTenant;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Http\Client\Request as HttpRequest;
use Illuminate\Support\Facades\Http;
use Tests\TestCase;

/**
 * O dono conecta a própria conta Asaas: a chave é validada, o webhook nasce na
 * conta dele com URL e token próprios, e nada é gravado se algo falhar.
 */
class ConexaoContaAsaasTest extends TestCase
{
    use RefreshDatabase;

    private string $chave;

    /** @var array<string, mixed> */
    private array $respostas = [];

    private bool $fakeRegistrado = false;

    protected function setUp(): void
    {
        parent::setUp();
        config()->set('payments.asaas.environment', 'sandbox');
        config()->set('payments.asaas.base_url', null);
        config()->set('app.url', 'https://app.exemplo.test');
        $this->chave = '$aact_hmlg_'.str_repeat('k', 48);
        $this->planoSaas();
        $this->atuarComoDono();
    }

    /**
     * Asaas falso. Cada chave do array troca a resposta de um endpoint.
     *
     * @param  array<string, mixed>  $respostas
     */
    private function fakeAsaas(array $respostas = []): void
    {
        // Http::fake soma callbacks (o primeiro vence): registra um só, que lê
        // as respostas atuais — assim um teste pode trocá-las no meio.
        $this->respostas = $respostas + [
            'wallets' => Http::response(['data' => [['object' => 'wallet', 'id' => 'wal_1']]]),
            'commercial' => Http::response(['tradingName' => 'Barbearia do Asaas', 'email' => 'financeiro@exemplo.test']),
            'pix' => Http::response(['totalCount' => 1, 'data' => [['id' => 'key_1', 'status' => 'ACTIVE']]]),
            'listWebhooks' => Http::response(['data' => []]),
            'saveWebhook' => Http::response(['id' => 'wh_1']),
        ];
        if ($this->fakeRegistrado) {
            return;
        }
        $this->fakeRegistrado = true;

        Http::fake(function (HttpRequest $req) {
            $r = $this->respostas;
            $path = (string) parse_url($req->url(), PHP_URL_PATH);

            return match (true) {
                str_ends_with($path, '/wallets') => $r['wallets'],
                str_ends_with($path, '/myAccount/commercialInfo') => $r['commercial'],
                str_ends_with($path, '/pix/addressKeys') => $r['pix'],
                $req->method() === 'GET' && str_ends_with($path, '/webhooks') => $r['listWebhooks'],
                str_contains($path, '/webhooks') => $r['saveWebhook'],
                default => Http::response([], 404),
            };
        });
    }

    private function conectar(?string $chave = null)
    {
        return $this->postJson('/api/configuracoes/pagamento/conta', ['apiKey' => $chave ?? $this->chave]);
    }

    private function contaAtiva(): ?PaymentAccount
    {
        return PaymentAccount::where('status', 'active')->first();
    }

    public function test_dono_conecta_a_conta_e_o_webhook_nasce_com_url_e_token_proprios(): void
    {
        $this->fakeAsaas();

        $resp = $this->conectar()->assertOk()
            ->assertJsonPath('hasActiveAccount', true)
            ->assertJsonPath('asaasEnvironment', 'sandbox')
            ->assertJsonPath('account.name', 'Barbearia do Asaas')
            ->assertJsonPath('account.webhook', true)
            ->assertJsonPath('account.pix', true)
            ->assertJsonPath('account.cartao', false);
        // A chave nunca volta na resposta.
        $this->assertStringNotContainsString($this->chave, $resp->getContent());

        $conta = $this->contaAtiva();
        $this->assertSame('wal_1', $conta->provider_account_id);
        $this->assertSame($this->chave, $conta->access_token);
        $this->assertSame('wh_1', $conta->webhook_id);
        $this->assertSame(64, strlen((string) $conta->webhook_token));
        $this->assertNotNull($conta->connected_at);

        Http::assertSent(fn (HttpRequest $req) => $req->method() === 'POST'
            && str_ends_with((string) parse_url($req->url(), PHP_URL_PATH), '/webhooks')
            && $req->hasHeader('access_token', $this->chave)
            && $req['url'] === 'https://app.exemplo.test/api/webhooks/payments/asaas/'.$conta->id
            && $req['authToken'] === $conta->webhook_token
            && in_array('PAYMENT_RECEIVED', $req['events'], true));
        $this->assertDatabaseHas('tenant_audit_logs', ['action' => 'payment_account_connected']);
    }

    public function test_webhook_da_conta_confirma_o_pagamento_so_com_o_token_dela(): void
    {
        $this->fakeAsaas();
        $this->conectar()->assertOk();
        $conta = $this->contaAtiva();
        config()->set('payments.asaas.webhook_token', 'TOKEN_GLOBAL');

        $pagamento = Payment::create([
            'payment_account_id' => $conta->id, 'provider' => 'asaas', 'provider_payment_id' => 'pay_9',
            'amount' => '30.00', 'platform_fee' => '0.00', 'net_amount' => '30.00', 'method' => 'pix', 'status' => 'pending',
        ]);
        $evento = ['event' => 'PAYMENT_RECEIVED', 'payment' => ['id' => 'pay_9', 'status' => 'RECEIVED']];
        $url = '/api/webhooks/payments/asaas/'.$conta->id;

        $this->postJson($url, $evento, ['asaas-access-token' => 'TOKEN_GLOBAL'])->assertForbidden();
        $this->postJson($url, $evento, ['asaas-access-token' => 'errado'])->assertForbidden();
        $this->postJson('/api/webhooks/payments/asaas/inexistente', $evento, ['asaas-access-token' => $conta->webhook_token])->assertForbidden();
        $this->assertSame(PaymentStatus::Pending, $pagamento->fresh()->status);

        $this->postJson($url, $evento, ['asaas-access-token' => $conta->webhook_token])->assertOk();
        $this->assertSame(PaymentStatus::Paid, $pagamento->fresh()->status);
    }

    public function test_token_de_uma_barbearia_nao_mexe_no_pagamento_de_outra(): void
    {
        $this->fakeAsaas();
        $this->conectar()->assertOk();
        $conta = $this->contaAtiva();

        $outra = $this->criarTenant('outra', 'outra');
        $alheio = app(CurrentTenant::class)->run($outra, fn () => Payment::create([
            'provider' => 'asaas', 'provider_payment_id' => 'pay_outra',
            'amount' => '50.00', 'platform_fee' => '0.00', 'net_amount' => '50.00', 'method' => 'pix', 'status' => 'pending',
        ]));

        $this->postJson('/api/webhooks/payments/asaas/'.$conta->id,
            ['event' => 'PAYMENT_RECEIVED', 'payment' => ['id' => 'pay_outra', 'status' => 'RECEIVED']],
            ['asaas-access-token' => $conta->webhook_token],
        )->assertOk();

        $this->assertSame(PaymentStatus::Pending, Payment::withoutGlobalScope(TenantScope::class)->find($alheio->id)->status);
    }

    public function test_chave_recusada_pelo_asaas_nao_grava_nada(): void
    {
        $this->fakeAsaas(['wallets' => Http::response(['errors' => [['code' => 'invalid_access_token']]], 401)]);

        $this->conectar()->assertStatus(422)->assertJsonValidationErrorFor('apiKey');
        $this->assertStringContainsString('Sandbox', $this->conectar()->json('errors.apiKey.0'));
        $this->assertSame(0, PaymentAccount::count());
        Http::assertNotSent(fn (HttpRequest $req) => str_contains($req->url(), '/webhooks'));
    }

    public function test_chave_do_outro_ambiente_e_avisada_antes_de_chamar_o_asaas(): void
    {
        $this->fakeAsaas();

        $this->conectar('$aact_prod_'.str_repeat('k', 48))->assertStatus(422)
            ->assertJsonPath('errors.apiKey.0', 'Esta é uma chave de produção. Este ambiente é de testes: use a chave da sua conta Sandbox (sandbox.asaas.com).');
        Http::assertNothingSent();
    }

    public function test_webhook_recusado_nao_ativa_a_conta(): void
    {
        $this->fakeAsaas(['saveWebhook' => Http::response(['errors' => [['code' => 'invalid_url', 'description' => 'A URL informada é inválida.']]], 400)]);

        $this->conectar()->assertStatus(422);
        $this->assertStringContainsString('A URL informada é inválida.', $this->conectar()->json('errors.apiKey.0'));
        $this->assertSame(0, PaymentAccount::count());
    }

    public function test_reconectar_a_mesma_conta_atualiza_o_webhook_sem_duplicar(): void
    {
        $this->fakeAsaas();
        $this->conectar()->assertOk();
        $conta = $this->contaAtiva();
        $tokenAntigo = $conta->webhook_token;

        $this->fakeAsaas(['listWebhooks' => Http::response(['data' => [[
            'id' => 'wh_1', 'url' => 'https://app.exemplo.test/api/webhooks/payments/asaas/'.$conta->id,
        ]]])]);
        $this->conectar('$aact_hmlg_'.str_repeat('n', 48))->assertOk();

        $this->assertSame(1, PaymentAccount::count());
        $nova = $this->contaAtiva();
        $this->assertSame($conta->id, $nova->id);
        $this->assertNotSame($tokenAntigo, $nova->webhook_token);
        Http::assertSent(fn (HttpRequest $req) => $req->method() === 'PUT' && str_ends_with($req->url(), '/webhooks/wh_1'));
        // Só a primeira conexão criou webhook; a segunda atualizou o mesmo.
        $this->assertCount(1, Http::recorded(fn (HttpRequest $req) => $req->method() === 'POST'));
    }

    public function test_trocar_para_outra_conta_preserva_a_antiga_para_os_pagamentos_dela(): void
    {
        $antiga = PaymentAccount::create([
            'provider' => 'asaas', 'provider_account_id' => 'wal_antiga', 'access_token' => 'CHAVE_ANTIGA',
            'status' => 'active', 'pix_enabled' => true, 'credit_card_enabled' => true,
        ]);
        Payment::create([
            'payment_account_id' => $antiga->id, 'provider' => 'asaas', 'provider_payment_id' => 'pay_velho',
            'amount' => '30.00', 'platform_fee' => '0.00', 'net_amount' => '30.00', 'method' => 'pix', 'status' => 'paid',
        ]);
        $this->fakeAsaas();

        $this->conectar()->assertOk();

        $this->assertSame('inactive', $antiga->fresh()->status);
        $this->assertSame('CHAVE_ANTIGA', $antiga->fresh()->access_token); // estornos dos pagamentos antigos
        $nova = $this->contaAtiva();
        $this->assertNotSame($antiga->id, $nova->id);
        $this->assertSame('wal_1', $nova->provider_account_id);
    }

    public function test_formas_aceitas_pix_exige_chave_pix_e_uma_forma_fica_ligada(): void
    {
        $this->fakeAsaas(['pix' => Http::response(['totalCount' => 0, 'data' => []])]);
        $this->conectar()->assertOk()->assertJsonPath('account.pix', false);

        $this->patchJson('/api/configuracoes/pagamento/conta', ['pix' => true])->assertStatus(422)
            ->assertJsonPath('errors.pix.0', 'Sua conta Asaas ainda não tem chave Pix. Cadastre uma em Pix › Minhas chaves no Asaas e tente de novo.');

        $this->patchJson('/api/configuracoes/pagamento/conta', ['cartao' => true])->assertOk()->assertJsonPath('account.cartao', true);
        $this->patchJson('/api/configuracoes/pagamento', ['onlinePaymentEnabled' => true])->assertOk();
        $this->getJson('/api/pagamentos/metodos')->assertJson(['pix' => false, 'cartao' => true]);

        $this->patchJson('/api/configuracoes/pagamento/conta', ['cartao' => false])->assertStatus(422)->assertJsonValidationErrorFor('cartao');
    }

    public function test_so_o_dono_e_so_com_plano_que_inclui_pagamento_online(): void
    {
        $this->fakeAsaas();

        $this->atuarComo('gerente');
        $this->conectar()->assertForbidden();

        $this->atuarComoDono();
        $this->tenant->update(['saas_plan_id' => null]);
        $this->conectar()->assertStatus(422)->assertJsonValidationErrorFor('apiKey');
        Http::assertNothingSent();
    }

    public function test_conta_nao_aparece_para_outra_barbearia(): void
    {
        $this->fakeAsaas();
        $this->conectar()->assertOk();

        $outra = $this->criarTenant('outra', 'outra');
        $this->assertFalse(app(CurrentTenant::class)->run($outra, fn () => PaymentAccount::where('status', 'active')->exists()));
    }
}
