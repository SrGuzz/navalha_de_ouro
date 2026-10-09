<?php

namespace Tests\Feature;

use App\Enums\DomainProvisioningStatus;
use App\Enums\TenantStatus;
use App\Enums\UserType;
use App\Jobs\AuthorizeFirebaseDomain;
use App\Jobs\ProvisionTenantDomain;
use App\Jobs\SendTenantReadyEmail;
use App\Mail\TenantProvisioningStartedMail;
use App\Mail\TenantReadyMail;
use App\Models\TenantDomainProvisioning;
use App\Models\User;
use App\Support\DomainProvisioning\CloudflareDnsClient;
use App\Support\DomainProvisioning\NorthflankClient;
use App\Support\Platform\TenantProvisioningService;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Http\Client\Request;
use Illuminate\Mail\SendQueuedMailable;
use Illuminate\Support\Facades\Http;
use Illuminate\Support\Facades\Mail;
use Illuminate\Support\Facades\Queue;
use Laravel\Sanctum\Sanctum;
use Tests\TestCase;

class TenantDomainProvisioningTest extends TestCase
{
    use RefreshDatabase;

    protected function setUp(): void
    {
        parent::setUp();

        config()->set('domain_provisioning.enabled', true);
        config()->set('domain_provisioning.northflank', [
            'api_url' => 'https://api.northflank.test/v1',
            'token' => 'nf-secret',
            'team_id' => 'team-1',
            'domain' => 'awcode.test',
            'project_id' => 'project-1',
            'service_id' => 'web',
            'port_name' => 'http',
        ]);
        config()->set('domain_provisioning.cloudflare', [
            'api_url' => 'https://api.cloudflare.test/client/v4',
            'token' => 'cf-secret',
            'zone_id' => 'zone-1',
        ]);
        config()->set('tenant.domain', 'awcode.test');
        config()->set('tenant.local_subdomain', null);
        config()->set('tenant.https', true);
    }

    public function test_criacao_entra_na_fila_e_fica_inativa(): void
    {
        Queue::fake();
        $result = $this->provisionar();

        $this->assertSame(TenantStatus::Inactive, $result->tenant->status);
        $this->assertNotNull($result->provisioningToken);
        $this->assertDatabaseHas('tenant_domain_provisionings', [
            'tenant_id' => $result->tenant->id,
            'status' => DomainProvisioningStatus::Queued->value,
        ]);
        Queue::assertPushed(ProvisionTenantDomain::class, fn ($job) => $job->tenantId === $result->tenant->id);

        $this->getJson('/api/onboarding/provisioning/'.$result->provisioningToken)
            ->assertOk()
            ->assertJsonPath('ready', false)
            ->assertJsonPath('status', 'queued');
    }

    public function test_job_configura_provedores_valida_https_ativa_e_enfileira_email(): void
    {
        Queue::fake();
        $result = $this->provisionar();
        $subdomainGets = 0;

        Http::fake(function (Request $request) use (&$subdomainGets) {
            $url = $request->url();

            if ($request->method() === 'GET' && str_contains($url, 'northflank.test') && str_ends_with($url, '/subdomains/nova')) {
                $subdomainGets++;
                if ($subdomainGets === 1) {
                    return Http::response([], 404);
                }

                return Http::response(['data' => [
                    'content' => 'nova.awcode.test.target.dns.northflank.app',
                    'verified' => $subdomainGets >= 3,
                ]]);
            }
            if ($request->method() === 'POST' && str_ends_with($url, '/subdomains')) {
                return Http::response(['data' => [
                    'content' => 'nova.awcode.test.target.dns.northflank.app',
                    'verified' => false,
                ]]);
            }
            if ($request->method() === 'POST' && str_ends_with($url, '/verify')) {
                return Http::response(['data' => []]);
            }
            if ($request->method() === 'POST' && str_ends_with($url, '/assign')) {
                return Http::response(['data' => []]);
            }
            if ($request->method() === 'GET' && str_contains($url, 'cloudflare.test')) {
                return Http::response(['success' => true, 'result' => []]);
            }
            if ($request->method() === 'POST' && str_contains($url, 'cloudflare.test')) {
                return Http::response(['success' => true, 'result' => ['id' => 'dns-1']]);
            }
            if ($request->method() === 'GET' && $url === 'https://nova.awcode.test/api/health') {
                return Http::response(['status' => 'ok']);
            }

            return Http::response(['message' => 'unexpected '.$request->method().' '.$url], 500);
        });

        (new ProvisionTenantDomain($result->tenant->id))->handle(
            app(NorthflankClient::class),
            app(CloudflareDnsClient::class),
        );

        $this->assertSame(TenantStatus::Active, $result->tenant->refresh()->status);
        $provisioning = TenantDomainProvisioning::where('tenant_id', $result->tenant->id)->firstOrFail();
        $this->assertSame(DomainProvisioningStatus::Active, $provisioning->status);
        $this->assertSame('dns-1', $provisioning->cloudflare_record_id);
        $this->assertNotNull($provisioning->completed_at);
        Queue::assertPushed(SendTenantReadyEmail::class, fn ($job) => $job->tenantId === $result->tenant->id);
        Queue::assertPushed(AuthorizeFirebaseDomain::class, fn ($job) => $job->tenantId === $result->tenant->id);

        Http::assertSent(fn (Request $request) => str_contains($request->url(), 'cloudflare.test')
            && $request->method() === 'POST'
            && $request['type'] === 'CNAME'
            && $request['proxied'] === false);
    }

    public function test_email_de_acesso_e_enviado_uma_unica_vez(): void
    {
        Queue::fake();
        Mail::fake();
        $result = $this->provisionar();
        $provisioning = TenantDomainProvisioning::where('tenant_id', $result->tenant->id)->firstOrFail();
        $provisioning->forceFill(['status' => DomainProvisioningStatus::Active, 'completed_at' => now()])->save();

        $job = new SendTenantReadyEmail($result->tenant->id);
        $job->handle();
        $job->handle();

        Mail::assertSent(TenantReadyMail::class, 1);
        Mail::assertSent(TenantReadyMail::class, fn (TenantReadyMail $mail) => $mail->hasTo('dona@nova.test')
            && $mail->dados['loginUrl'] === 'https://nova.awcode.test/admin/login');
        $this->assertNotNull($provisioning->refresh()->notification_sent_at);
    }

    public function test_barbearia_criada_sem_automacao_pode_ter_o_dominio_provisionado_depois(): void
    {
        Queue::fake();
        config()->set('domain_provisioning.enabled', false);
        $resultado = $this->provisionar(); // automação desligada: ativa e sem registro
        $this->assertSame(TenantStatus::Active, $resultado->tenant->status);
        $this->assertNull($resultado->tenant->domainProvisioning);

        config()->set('domain_provisioning.enabled', true);
        $this->comoAdminDaPlataforma();
        $this->postJson('/api/platform/tenants/nova/provisioning/retry')->assertStatus(202);

        $registro = TenantDomainProvisioning::where('tenant_id', 'nova')->first();
        $this->assertNotNull($registro);
        $this->assertSame(DomainProvisioningStatus::Queued, $registro->status);
        // Não tira a barbearia do ar enquanto o domínio é configurado.
        $this->assertSame(TenantStatus::Active, $resultado->tenant->fresh()->status);
        Queue::assertPushed(ProvisionTenantDomain::class, fn ($job) => $job->tenantId === 'nova');
        // O dono recebe um link novo para acompanhar.
        Queue::assertPushed(SendQueuedMailable::class, fn ($job) => $job->mailable instanceof TenantProvisioningStartedMail);
    }

    public function test_cadastro_envia_ao_dono_o_link_de_acompanhamento(): void
    {
        Queue::fake();
        Mail::fake();
        $result = $this->provisionar();

        Mail::assertQueued(TenantProvisioningStartedMail::class, function (TenantProvisioningStartedMail $mail) use ($result) {
            return $mail->hasTo('dona@nova.test')
                && $mail->dados['dominio'] === 'nova.awcode.test'
                && $mail->dados['acompanhamentoUrl'] === 'https://awcode.test/cadastro/processando?token='.$result->provisioningToken;
        });
    }

    public function test_cadastro_sem_dono_nao_envia_link(): void
    {
        Queue::fake();
        Mail::fake();
        app(TenantProvisioningService::class)->provision(['id' => 'nova', 'nome' => 'Nova Barbearia', 'subdomain' => 'nova']);

        Mail::assertNothingQueued();
    }

    public function test_acompanhamento_mostra_etapas_concluidas_atual_e_proximas(): void
    {
        Queue::fake();
        $result = $this->provisionar();
        TenantDomainProvisioning::where('tenant_id', 'nova')->firstOrFail()->forceFill([
            'status' => DomainProvisioningStatus::VerifyingDns,
            'last_error' => 'O DNS ainda não foi reconhecido pelo Northflank.',
        ])->save();

        $resposta = $this->getJson('/api/onboarding/provisioning/'.$result->provisioningToken)
            ->assertOk()
            ->assertJsonPath('domain', 'nova.awcode.test')
            ->assertJsonPath('retrying', true)
            ->assertJsonPath('siteUrl', null)
            ->assertJsonMissing(['last_error' => 'O DNS ainda não foi reconhecido pelo Northflank.']);

        $this->assertSame(
            ['cadastro' => 'done', 'endereco' => 'done', 'dns' => 'current', 'sistema' => 'pending', 'https' => 'pending', 'pronto' => 'pending'],
            collect($resposta->json('steps'))->pluck('state', 'key')->all(),
        );
        $this->assertSame('Aguardando o DNS se propagar', $resposta->json('steps.2.detail'));
        $this->assertStringNotContainsString('Northflank', $resposta->getContent());
    }

    public function test_falha_marca_a_etapa_onde_parou(): void
    {
        Queue::fake();
        $result = $this->provisionar();
        TenantDomainProvisioning::where('tenant_id', 'nova')->firstOrFail()
            ->forceFill(['status' => DomainProvisioningStatus::AssigningService])->save();

        (new ProvisionTenantDomain('nova'))->failed(new \RuntimeException('HTTP 403'));

        $this->assertSame('assigning_service', TenantDomainProvisioning::where('tenant_id', 'nova')->value('failed_stage'));
        $resposta = $this->getJson('/api/onboarding/provisioning/'.$result->provisioningToken)
            ->assertOk()
            ->assertJsonPath('failed', true)
            ->assertJsonPath('retrying', false);
        $this->assertSame(
            ['cadastro' => 'done', 'endereco' => 'done', 'dns' => 'done', 'sistema' => 'failed', 'https' => 'pending', 'pronto' => 'pending'],
            collect($resposta->json('steps'))->pluck('state', 'key')->all(),
        );

        // Nova tentativa pelo painel limpa a etapa da falha.
        $this->comoAdminDaPlataforma();
        $this->postJson('/api/platform/tenants/nova/provisioning/retry')->assertStatus(202);
        $this->assertNull(TenantDomainProvisioning::where('tenant_id', 'nova')->value('failed_stage'));
    }

    public function test_acompanhamento_concluido_mostra_todas_as_etapas_e_os_links(): void
    {
        Queue::fake();
        $result = $this->provisionar();
        TenantDomainProvisioning::where('tenant_id', 'nova')->firstOrFail()
            ->forceFill(['status' => DomainProvisioningStatus::Active, 'completed_at' => now()])->save();

        $resposta = $this->getJson('/api/onboarding/provisioning/'.$result->provisioningToken)
            ->assertOk()
            ->assertJsonPath('ready', true)
            ->assertJsonPath('loginUrl', 'https://nova.awcode.test/admin/login')
            ->assertJsonPath('siteUrl', 'https://nova.awcode.test/');

        $this->assertSame(['done'], collect($resposta->json('steps'))->pluck('state')->unique()->values()->all());
        $this->assertNotNull($resposta->json('completedAt'));
    }

    public function test_provisionar_depois_exige_automacao_ligada(): void
    {
        Queue::fake();
        config()->set('domain_provisioning.enabled', false);
        $this->provisionar();

        $this->comoAdminDaPlataforma();
        $this->postJson('/api/platform/tenants/nova/provisioning/retry')->assertStatus(409);
        $this->assertSame(0, TenantDomainProvisioning::count());
    }

    private function comoAdminDaPlataforma(): void
    {
        $admin = new User;
        $admin->forceFill([
            'name' => 'Super Admin', 'email' => 'admin@plataforma.com',
            'password' => 'senha1234', 'user_type' => UserType::PlatformAdmin, 'tenant_id' => null,
        ]);
        $admin->saveQuietly();
        Sanctum::actingAs($admin);
    }

    private function provisionar()
    {
        return app(TenantProvisioningService::class)->provision([
            'id' => 'nova',
            'nome' => 'Nova Barbearia',
            'subdomain' => 'nova',
            'owner' => [
                'nome' => 'Dona',
                'email' => 'dona@nova.test',
                'telefone' => '5511999990000',
                'password' => 'segredo123',
                'telefoneVerificadoEm' => now(),
            ],
        ]);
    }
}
