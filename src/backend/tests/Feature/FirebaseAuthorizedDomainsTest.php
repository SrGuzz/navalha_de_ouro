<?php

namespace Tests\Feature;

use App\Enums\TenantStatus;
use App\Jobs\AuthorizeFirebaseDomain;
use App\Models\PlatformAuditLog;
use App\Models\Tenant;
use App\Support\DomainProvisioning\FirebaseAuthorizedDomainsClient;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Http\Client\Request;
use Illuminate\Support\Facades\Http;
use RuntimeException;
use Tests\TestCase;

/**
 * Inclusão automática do host da barbearia em "Authorized domains" do
 * Firebase Auth (sem isso o SMS de verificação falha no reCAPTCHA).
 */
class FirebaseAuthorizedDomainsTest extends TestCase
{
    use RefreshDatabase;

    private const CONFIG_URL = 'https://identity.test/admin/v2/projects/proj-hml/config';

    private string $publicKey;

    protected function setUp(): void
    {
        parent::setUp();
        // Chave descartável gerada no teste (nenhuma chave privada fica no repositório).
        // No Windows o PHP precisa do openssl.cnf que acompanha a instalação.
        $opcoes = ['private_key_bits' => 2048, 'private_key_type' => OPENSSL_KEYTYPE_RSA];
        $cnf = dirname(PHP_BINARY).'/extras/ssl/openssl.cnf';
        if (is_file($cnf)) {
            $opcoes['config'] = $cnf;
        }
        $chave = openssl_pkey_new($opcoes);
        openssl_pkey_export($chave, $privada, null, $opcoes);
        $this->publicKey = openssl_pkey_get_details($chave)['key'];

        config()->set('tenant.domain', 'awcode.test');
        config()->set('domain_provisioning.firebase', [
            'credentials' => base64_encode((string) json_encode([
                'type' => 'service_account', 'client_email' => 'dominios@proj-hml.iam.gserviceaccount.com', 'private_key' => $privada,
            ])),
            'project_id' => 'proj-hml',
            'api_url' => 'https://identity.test/admin/v2',
            'token_url' => 'https://oauth.test/token',
        ]);
    }

    private function barbearia(string $id, string $sub, TenantStatus $status = TenantStatus::Active): Tenant
    {
        return $this->criarTenant($id, $sub, ['status' => $status]);
    }

    /** @param list<string> $dominios */
    private function fakeGoogle(array $dominios, int $statusPatch = 200): void
    {
        Http::fake([
            'oauth.test/*' => Http::response(['access_token' => 'tok-123', 'expires_in' => 3600]),
            'identity.test/*' => fn (Request $r) => $r->method() === 'GET'
                ? Http::response(['authorizedDomains' => $dominios])
                : Http::response(['authorizedDomains' => $r['authorizedDomains']], $statusPatch),
        ]);
    }

    public function test_inclui_o_host_mantendo_os_dominios_existentes(): void
    {
        $tenant = $this->barbearia('t-nova', 'nova');
        $this->fakeGoogle(['localhost', 'app.awcode.test']);

        AuthorizeFirebaseDomain::dispatchSync($tenant->id);

        Http::assertSent(function (Request $r) {
            if ($r->url() !== 'https://oauth.test/token') {
                return false;
            }
            // JWT da conta de serviço assinado com a chave dela (RS256).
            [$h, $c, $sig] = explode('.', $r['assertion']);
            $ok = openssl_verify("{$h}.{$c}", base64_decode(strtr($sig, '-_', '+/')), $this->publicKey, OPENSSL_ALGO_SHA256) === 1;
            $claims = json_decode(base64_decode(strtr($c, '-_', '+/')), true);

            return $ok && $r['grant_type'] === 'urn:ietf:params:oauth:grant-type:jwt-bearer'
                && $claims['iss'] === 'dominios@proj-hml.iam.gserviceaccount.com' && $claims['aud'] === 'https://oauth.test/token';
        });
        Http::assertSent(fn (Request $r) => $r->method() === 'PATCH'
            && $r->url() === self::CONFIG_URL.'?updateMask=authorizedDomains'
            && $r->hasHeader('Authorization', 'Bearer tok-123')
            && $r['authorizedDomains'] === ['localhost', 'app.awcode.test', 'nova.awcode.test']);
        $this->assertTrue(PlatformAuditLog::where('action', 'tenant_firebase_domain_authorized')->exists());
    }

    public function test_host_ja_autorizado_nao_altera_nada(): void
    {
        $tenant = $this->barbearia('t-nova', 'nova');
        $this->fakeGoogle(['NOVA.awcode.test']);

        AuthorizeFirebaseDomain::dispatchSync($tenant->id);

        Http::assertNotSent(fn (Request $r) => $r->method() === 'PATCH');
    }

    public function test_sem_credencial_a_etapa_e_ignorada(): void
    {
        config()->set('domain_provisioning.firebase.credentials', null);
        Http::fake();
        $tenant = $this->barbearia('t-nova', 'nova');

        AuthorizeFirebaseDomain::dispatchSync($tenant->id);

        Http::assertNothingSent();
        $this->artisan('firebase:authorize-domains')->assertFailed();
    }

    public function test_erro_do_google_falha_sem_expor_o_token(): void
    {
        $this->fakeGoogle(['localhost'], 403);

        try {
            app(FirebaseAuthorizedDomainsClient::class)->ensure('nova.awcode.test');
            $this->fail('Deveria falhar.');
        } catch (RuntimeException $e) {
            $this->assertSame('Não foi possível incluir o domínio no Firebase (HTTP 403).', $e->getMessage());
            $this->assertStringNotContainsString('tok-123', $e->getMessage());
        }
    }

    public function test_comando_autoriza_as_barbearias_ativas_que_ja_existiam(): void
    {
        $this->barbearia('t-a', 'awcode');
        $this->barbearia('t-b', 'inativa', TenantStatus::Inactive);
        $this->fakeGoogle(['localhost']);

        $this->artisan('firebase:authorize-domains')->assertSuccessful();

        $patch = collect(Http::recorded())->map(fn ($par) => $par[0])->filter(fn (Request $r) => $r->method() === 'PATCH');
        $incluidos = $patch->map(fn (Request $r) => last($r['authorizedDomains']))->all();
        $this->assertContains('awcode.awcode.test', $incluidos);
        $this->assertNotContains('inativa.awcode.test', $incluidos);
    }
}
