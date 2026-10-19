<?php

namespace Tests\Feature;

use App\Models\Assinatura;
use App\Models\Cliente;
use App\Models\CustomerCard;
use App\Models\PaymentAccount;
use App\Models\Plano;
use App\Models\TenantAuditLog;
use App\Support\Memberships\MembershipBenefitVersions;
use App\Support\Memberships\MembershipBillingException;
use App\Support\Memberships\MembershipManager;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Http\Client\Request;
use Illuminate\Support\Facades\Cache;
use Illuminate\Support\Facades\Http;
use Illuminate\Support\Facades\Mail;
use Illuminate\Support\Str;
use Tests\TestCase;

class MembershipIntentRecoveryTest extends TestCase
{
    use RefreshDatabase;

    private Cliente $cliente;

    private Plano $anterior;

    private Plano $novo;

    private CustomerCard $card;

    private Assinatura $assinatura;

    protected function setUp(): void
    {
        parent::setUp();
        Mail::fake();
        Http::preventStrayRequests();
        $account = PaymentAccount::create(['provider' => 'asaas', 'access_token' => 'fake', 'status' => 'active', 'credit_card_enabled' => true]);
        $this->cliente = Cliente::factory()->create();
        $this->anterior = Plano::create(['nome' => 'Anterior', 'preco_mensal' => 89.90, 'ciclo' => 'mensal']);
        $this->novo = Plano::create(['nome' => 'Novo', 'preco_mensal' => 129.90, 'ciclo' => 'mensal']);
        $this->card = CustomerCard::create([
            'cliente_id' => $this->cliente->id, 'payment_account_id' => $account->id,
            'provider' => 'asaas', 'provider_token' => 'fake-card', 'holder_name' => 'CLIENTE TESTE',
            'last_four' => '1111', 'brand' => 'Visa', 'expiry_month' => 12, 'expiry_year' => 2030,
        ]);
        $this->assinatura = Assinatura::create([
            'cliente_id' => $this->cliente->id, 'plano_id' => $this->anterior->id, 'status' => 'ativo',
            'contracted_price' => 89.90, 'billing_cycle' => 'mensal', 'provider' => 'asaas',
            'provider_subscription_id' => 'sub_intent', 'customer_card_id' => $this->card->id,
        ]);
    }

    public function test_retry_aninhado_durante_put_nao_rouba_ownership_e_troca_finaliza(): void
    {
        $puts = 0;
        Http::fake(function (Request $request) use (&$puts) {
            $this->assertSame('PUT', $request->method());
            $puts++;
            $originalToken = $this->cliente->fresh()->membership_intent_token;
            Cache::lock(MembershipManager::chaveDaTrava($this->tenant, $this->cliente))->forceRelease();
            try {
                MembershipManager::for($this->tenant)->subscribe($this->cliente, $this->novo, null, '127.0.0.1', $this->card);
                $this->fail('Retry da troca deve aguardar sem mutar o provedor.');
            } catch (MembershipBillingException $error) {
                $this->assertStringContainsString('troca anterior', $error->getMessage());
            }
            $this->assertSame($originalToken, $this->cliente->fresh()->membership_intent_token);

            return Http::response(['id' => 'sub_intent']);
        });
        $result = MembershipManager::for($this->tenant)->subscribe($this->cliente, $this->novo, null, '127.0.0.1', $this->card);
        $this->assertSame($this->novo->id, $result->plano_id);
        $this->assertSame('129.90', $result->contracted_price);
        $this->assertNull($this->cliente->fresh()->membership_intent_token);
        $this->assertSame(1, $puts);
    }

    public function test_uncertain_create_retry_keeps_original_benefit_version_after_plan_edit(): void
    {
        $versions = app(MembershipBenefitVersions::class);
        $versions->publish($this->novo);
        $originalVersion = $this->novo->benefit_version_id;
        $customer = Cliente::factory()->create();
        $card = $this->card->replicate();
        $card->id = (string) Str::ulid();
        $card->cliente_id = $customer->id;
        $card->save();
        $remoteCreated = false;
        $creates = 0;
        Http::fake(function (Request $request) use (&$remoteCreated, &$creates) {
            if ($request->method() === 'GET' && str_contains($request->url(), '/subscriptions?')) {
                return Http::response(['data' => $remoteCreated ? [['id' => 'sub_uncertain_version', 'status' => 'ACTIVE']] : []]);
            }
            if ($request->method() === 'POST' && str_ends_with($request->url(), '/subscriptions')) {
                $remoteCreated = true;
                $creates++;

                return Http::response([], 503);
            }

            return Http::response(['id' => 'cus_version']);
        });
        try {
            MembershipManager::for($this->tenant)->subscribe($customer, $this->novo, null, '127.0.0.1', $card);
            $this->fail('Expected uncertain remote response.');
        } catch (MembershipBillingException) {
            $this->assertNotNull($customer->fresh()->membership_intent_token);
        }
        $versions->publish($this->novo);
        $this->assertNotSame($originalVersion, $this->novo->benefit_version_id);
        $result = MembershipManager::for($this->tenant)->subscribe($customer, $this->novo, null, '127.0.0.1', $card);
        $this->assertSame($originalVersion, $result->benefit_version_id);
        $this->assertSame(1, $creates);
    }

    public function test_put_incerto_com_compensacao_confirmada_libera_intencao_e_cartao_criado(): void
    {
        $terms = [];
        Http::fake(function (Request $request) use (&$terms) {
            if ($request->method() === 'PUT' && str_ends_with($request->url(), '/subscriptions/sub_intent')) {
                $terms[] = $request['value'];

                return count($terms) === 1 ? Http::response([], 503) : Http::response(['id' => 'sub_intent']);
            }
            if (str_contains($request->url(), '/tokenizeCreditCard')) {
                return Http::response(['creditCardToken' => 'new-fake-card']);
            }

            return Http::response(['id' => 'cus_intent']);
        });
        try {
            MembershipManager::for($this->tenant)->subscribe($this->cliente, $this->novo, [
                'card' => ['number' => '4444444444444444', 'holderName' => 'CLIENTE TESTE', 'expiryMonth' => '12', 'expiryYear' => '2030', 'ccv' => '123'],
                'holder' => ['name' => 'Cliente Teste'],
            ], '127.0.0.1');
            $this->fail('PUT falhou.');
        } catch (MembershipBillingException) {
            $this->assertSame($this->anterior->id, $this->assinatura->fresh()->plano_id);
        }
        $this->assertSame([129.9, 89.9], $terms);
        $this->assertNull($this->cliente->fresh()->membership_intent_token);
        $this->assertSame(1, CustomerCard::where('cliente_id', $this->cliente->id)->count());
        $this->assertNotNull($this->card->fresh());
    }

    public function test_compensacao_nao_depende_do_token_e_nao_limpa_intencao_mais_nova(): void
    {
        $newToken = Str::random(64);
        $terms = [];
        Http::fake(function (Request $request) use ($newToken, &$terms) {
            $terms[] = $request['value'];
            if (count($terms) === 1) {
                $this->cliente->forceFill(['membership_intent_token' => $newToken])->save();

                return Http::response([], 503);
            }

            return Http::response(['id' => 'sub_intent']);
        });
        try {
            MembershipManager::for($this->tenant)->subscribe($this->cliente, $this->novo, null, '127.0.0.1', $this->card);
            $this->fail('PUT falhou.');
        } catch (MembershipBillingException) {
            $this->assertSame($newToken, $this->cliente->fresh()->membership_intent_token);
        }
        $this->assertSame([129.9, 89.9], $terms);
        $this->assertSame($this->anterior->id, $this->assinatura->fresh()->plano_id);
    }

    private function pendente(): Cliente
    {
        $cliente = Cliente::factory()->create();
        $cliente->forceFill([
            'membership_intent_token' => Str::random(64), 'membership_intent_plano_id' => $this->novo->id,
            'membership_intent_started_at' => now()->subDays(2),
        ])->save();

        return $cliente;
    }

    private function resolucao(Cliente $cliente): array
    {
        return ['tenant' => $this->tenant->id, 'cliente' => $cliente->id,
            '--intencao' => hash('sha256', $cliente->membership_intent_token),
            '--motivo' => 'Ticket 123: ausência definitiva conferida no provedor',
            '--confirmo-provedor-ausente-ou-cancelado' => true, '--confirmo-sem-requisicao-em-voo' => true];
    }

    public function test_suporte_recusa_sem_confirmacoes_ou_motivo_e_nao_chama_http(): void
    {
        $cliente = $this->pendente();
        $options = $this->resolucao($cliente);
        foreach (['--motivo', '--confirmo-provedor-ausente-ou-cancelado', '--confirmo-sem-requisicao-em-voo'] as $missing) {
            $invalid = $options;
            unset($invalid[$missing]);
            $this->artisan('memberships:resolver-intencao', $invalid)->assertFailed();
            $this->assertSame($cliente->membership_intent_token, $cliente->fresh()->membership_intent_token);
        }
        $this->assertSame(0, TenantAuditLog::where('action', 'membership_intent_resolved_by_support')->count());
        Http::assertNothingSent();
    }

    public function test_suporte_resolve_com_auditoria_sem_token_e_repeticao_segura(): void
    {
        $cliente = $this->pendente();
        $options = $this->resolucao($cliente);
        $this->artisan('memberships:resolver-intencao', $options)->assertSuccessful();
        $this->artisan('memberships:resolver-intencao', $options)->assertSuccessful();
        $this->assertNull($cliente->fresh()->membership_intent_token);
        $audit = TenantAuditLog::where('action', 'membership_intent_resolved_by_support')->sole();
        $this->assertSame($cliente->id, $audit->target_id);
        $this->assertSame($this->tenant->id, $audit->tenant_id);
        $this->assertSame($options['--motivo'], $audit->metadata['motivo']);
        $this->assertTrue($audit->metadata['provedor_ausente_ou_cancelado_confirmado']);
        $this->assertStringNotContainsString($cliente->membership_intent_token, json_encode($audit->metadata));
        Http::assertNothingSent();
    }

    public function test_suporte_recusa_token_trocado_outro_tenant_e_plano_local_vigente(): void
    {
        $cliente = $this->pendente();
        $options = $this->resolucao($cliente);
        $cliente->forceFill(['membership_intent_token' => Str::random(64)])->save();
        $this->artisan('memberships:resolver-intencao', $options)->assertFailed();
        $options = $this->resolucao($cliente);
        $options['tenant'] = $this->criarTenant('outra-intencao', 'outra-intencao')->id;
        $this->artisan('memberships:resolver-intencao', $options)->assertFailed();
        $this->cliente->forceFill(['membership_intent_token' => Str::random(64), 'membership_intent_plano_id' => $this->novo->id])->save();
        $this->artisan('memberships:resolver-intencao', $this->resolucao($this->cliente))->assertFailed();
        $this->assertNotNull($this->cliente->fresh()->membership_intent_token);
        $this->assertSame(0, TenantAuditLog::where('action', 'membership_intent_resolved_by_support')->count());
        Http::assertNothingSent();
    }
}
