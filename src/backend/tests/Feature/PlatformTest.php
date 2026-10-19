<?php

namespace Tests\Feature;

use App\Enums\UserType;
use App\Models\Cliente;
use App\Models\PlatformAuditLog;
use App\Models\Scopes\TenantScope;
use App\Models\Tenant;
use App\Models\User;
use App\Support\CurrentTenant;
use App\Support\TenantUrlGenerator;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\Http;
use Illuminate\Testing\TestResponse;
use Laravel\Sanctum\PersonalAccessToken;
use Laravel\Sanctum\Sanctum;
use Tests\TestCase;

class PlatformTest extends TestCase
{
    use RefreshDatabase;

    private function platformAdmin(): User
    {
        $admin = new User;
        $admin->forceFill([
            'name' => 'Super Admin', 'email' => 'admin@barberflow.com.br',
            'password' => 'senha1234', 'user_type' => UserType::PlatformAdmin, 'tenant_id' => null,
        ]);
        $admin->saveQuietly();

        return $admin;
    }

    private function usuarioTenant(): User
    {
        // Sob o contexto do TestCase (tenant A): user_type = tenant, tenant_id = A.
        return User::create([
            'name' => 'Recepção', 'email' => 'recepcao@tenant.com', 'password' => 'senha1234',
        ]);
    }

    // --- Super Admin / autorização ---

    public function test_super_admin_faz_login_e_acessa_a_plataforma(): void
    {
        $this->platformAdmin();

        $token = $this->postJson('/api/platform/auth/login', [
            'email' => 'admin@barberflow.com.br', 'password' => 'senha1234',
        ])->assertOk()->json('token');

        // Contexto de plataforma = sem tenant (em produção o ResolveTenant não
        // roda nestas rotas). Espelhamos aqui para o token resolver o admin.
        app(CurrentTenant::class)->forget();

        $this->withHeader('Authorization', "Bearer {$token}")
            ->getJson('/api/platform/dashboard')->assertOk()->assertJsonStructure(['tenants', 'saasPlans']);
    }

    /** Requisições independentes com PAT real, sem reaproveitar o guard Sanctum. */
    private function platformRequest(string $method, string $path, ?string $token = null, array $body = []): TestResponse
    {
        app(CurrentTenant::class)->forget();
        app('auth')->forgetGuards();

        return $this->json($method, 'http://app.localhost/api/platform'.$path, $body,
            $token === null ? [] : ['Authorization' => "Bearer {$token}"]);
    }

    public function test_logout_platform_revoga_o_pat_real_e_recusa_reutilizacao(): void
    {
        $this->platformAdmin();
        $token = $this->platformRequest('POST', '/auth/login', body: [
            'email' => 'admin@barberflow.com.br', 'password' => 'senha1234',
        ])->assertOk()->json('token');

        $this->platformRequest('GET', '/auth/me', $token)->assertOk();
        $this->platformRequest('POST', '/auth/logout', $token)->assertNoContent();
        $this->platformRequest('GET', '/auth/me', $token)->assertUnauthorized();
        $this->platformRequest('POST', '/auth/logout', $token)->assertUnauthorized();
    }

    public function test_logout_platform_preserva_pat_de_outro_login_independente(): void
    {
        $this->platformAdmin();
        $credentials = ['email' => 'admin@barberflow.com.br', 'password' => 'senha1234'];
        $first = $this->platformRequest('POST', '/auth/login', body: $credentials)->assertOk()->json('token');
        $second = $this->platformRequest('POST', '/auth/login', body: $credentials)->assertOk()->json('token');

        $this->platformRequest('POST', '/auth/logout', $first)->assertNoContent();
        $this->platformRequest('GET', '/auth/me', $first)->assertUnauthorized();
        $this->platformRequest('GET', '/auth/me', $second)->assertOk();
    }

    public function test_logout_platform_exige_autenticacao_e_rejeita_pat_tenant(): void
    {
        $tenantToken = $this->usuarioTenant()->createToken('spa')->plainTextToken;

        $this->platformRequest('POST', '/auth/logout')->assertUnauthorized();
        $this->platformRequest('POST', '/auth/logout', $tenantToken)->assertForbidden();
        $this->assertNotNull(PersonalAccessToken::findToken($tenantToken));
    }

    public function test_super_admin_nao_pertence_a_tenant(): void
    {
        $admin = $this->platformAdmin();

        $this->assertNull($admin->tenant_id);
        $this->assertTrue($admin->isPlatformAdmin());
    }

    public function test_usuario_tenant_nao_acessa_a_plataforma(): void
    {
        Sanctum::actingAs($this->usuarioTenant());

        $this->getJson('/api/platform/dashboard')->assertForbidden();
    }

    public function test_tenant_id_null_sozinho_nao_concede_acesso_admin(): void
    {
        // Usuário com tenant_id null porém user_type=tenant → NÃO é admin.
        $u = new User;
        $u->forceFill([
            'name' => 'Fantasma', 'email' => 'fantasma@x.com', 'password' => 'senha1234',
            'user_type' => UserType::Tenant, 'tenant_id' => null,
        ]);
        $u->saveQuietly();

        Sanctum::actingAs($u);
        $this->getJson('/api/platform/dashboard')->assertForbidden();
    }

    // --- Separação de contextos ---

    public function test_rotas_platform_nao_executam_resolve_tenant(): void
    {
        // Sem contexto e com host sem tenant válido: rota tenant daria 404,
        // mas a rota platform NÃO passa pelo ResolveTenant (credenciais → 422).
        app(CurrentTenant::class)->forget();

        $this->postJson('http://qualquer.coisa/api/platform/auth/login', [
            'email' => 'x@y.com', 'password' => 'errada',
        ])->assertStatus(422);
    }

    public function test_rota_tenant_executa_resolve_tenant(): void
    {
        app(CurrentTenant::class)->forget();

        $this->getJson('http://naoexiste.'.config('tenant.domain').'/api/barbeiros')->assertNotFound();
    }

    public function test_current_tenant_vazio_no_contexto_platform(): void
    {
        app(CurrentTenant::class)->forget();
        Sanctum::actingAs($this->platformAdmin());

        // Funciona mesmo sem tenant no contexto (plataforma é global).
        $this->getJson('/api/platform/dashboard')->assertOk();
    }

    public function test_super_admin_ve_todos_os_tenants(): void
    {
        $this->criarTenant('tenant-b', 'tenant-b');
        Sanctum::actingAs($this->platformAdmin());

        // Tenant não é scoped → lista global (A do TestCase + B). Agora paginado.
        $this->getJson('/api/platform/tenants')->assertOk()->assertJsonCount(2, 'data');
    }

    public function test_gestao_de_tenant_suspende_e_bloqueia_acesso(): void
    {
        Sanctum::actingAs($this->platformAdmin());

        $this->postJson('/api/platform/tenants/'.$this->tenant->id.'/suspend')
            ->assertOk()->assertJsonFragment(['status' => 'suspended']);

        // Tenant suspenso: acesso tenant bloqueado (403).
        app(CurrentTenant::class)->forget();
        $this->getJson('http://navalhadeouro.'.config('tenant.domain').'/api/barbeiros')->assertForbidden();
    }

    public function test_suspensao_registra_o_motivo_na_auditoria(): void
    {
        $admin = $this->platformAdmin();
        Sanctum::actingAs($admin);

        $this->postJson('/api/platform/tenants/'.$this->tenant->id.'/suspend', ['motivo' => 'Inadimplência'])
            ->assertOk()->assertJsonFragment(['status' => 'suspended']);

        $log = PlatformAuditLog::where('action', 'tenant_suspended')->where('target_id', $this->tenant->id)->firstOrFail();
        $this->assertSame('Inadimplência', $log->metadata['motivo'] ?? null);

        // Vitrine e API da barbearia bloqueadas; reativar devolve o acesso.
        // Visitante da vitrine (a sessão do admin da plataforma não vale na barbearia).
        app(CurrentTenant::class)->forget();
        $this->app['auth']->forgetGuards();
        $this->getJson('http://navalhadeouro.'.config('tenant.domain').'/api/barbearia')->assertForbidden();
        Sanctum::actingAs($admin);
        $this->postJson('/api/platform/tenants/'.$this->tenant->id.'/activate')->assertOk()->assertJsonFragment(['status' => 'active']);
        app(CurrentTenant::class)->forget();
        $this->app['auth']->forgetGuards();
        $this->getJson('http://navalhadeouro.'.config('tenant.domain').'/api/barbearia')->assertOk();
    }

    // --- OAuth multi-tenant (state assinado) ---

    public function test_oauth_state_resolve_o_tenant_correto(): void
    {
        $tenantB = $this->criarTenant('tenant-b', 'tenant-b');
        config()->set('services.google.client_id', 'cid');
        config()->set('services.google.client_secret', 'sec');
        Http::fake([
            'oauth2.googleapis.com/*' => Http::response(['access_token' => 'ya29.fake']),
            'www.googleapis.com/*' => Http::response(['sub' => 'google-joao', 'email' => 'joao@gmail.com', 'email_verified' => true, 'name' => 'João']),
        ]);

        app(CurrentTenant::class)->set($tenantB);
        $oauthRedirect = $this->get('/api/auth/google/redirect');
        parse_str((string) parse_url((string) $oauthRedirect->headers->get('Location'), PHP_URL_QUERY), $oauthQuery);
        $state = $oauthQuery['state'];
        app(CurrentTenant::class)->forget();

        $response = $this->get('/api/auth/google/callback?code=abc&state='.urlencode($state));
        $response->assertRedirect();
        $location = (string) $response->headers->get('Location');
        $this->assertStringContainsString('/login/google#token=', $location);
        $this->assertStringNotContainsString('?token=', $location);

        $existeEmB = app(CurrentTenant::class)->run($tenantB, fn () => Cliente::whereRaw('LOWER(email) = ?', ['joao@gmail.com'])->exists());
        $existeEmA = app(CurrentTenant::class)->run($this->tenant, fn () => Cliente::whereRaw('LOWER(email) = ?', ['joao@gmail.com'])->exists());
        $this->assertTrue($existeEmB);
        $this->assertFalse($existeEmA);
    }

    public function test_oauth_state_nao_pode_ser_reutilizado(): void
    {
        config()->set('services.google.client_id', 'cid');
        config()->set('services.google.client_secret', 'sec');
        Http::fake([
            'oauth2.googleapis.com/*' => Http::response(['access_token' => 'ya29.fake']),
            'www.googleapis.com/*' => Http::response(['sub' => 'google-joao', 'email' => 'joao@gmail.com', 'email_verified' => true, 'name' => 'João']),
        ]);

        $redirect = $this->get('/api/auth/google/redirect');
        parse_str((string) parse_url((string) $redirect->headers->get('Location'), PHP_URL_QUERY), $query);
        $callback = '/api/auth/google/callback?code=abc&state='.urlencode($query['state']);

        $this->get($callback)->assertRedirect();
        Http::assertSentCount(2);

        $this->get($callback)->assertRedirect();
        Http::assertSentCount(2); // o replay foi rejeitado antes de falar com Google
    }

    public function test_oauth_state_adulterado_e_rejeitado(): void
    {
        config()->set('services.google.client_id', 'cid');
        Http::fake();

        $this->get('/api/auth/google/callback?code=abc&state=adulterado')
            ->assertRedirect();

        // Nenhum cliente criado (bypass do scope para varrer todos os tenants).
        $this->assertSame(0, Cliente::withoutGlobalScope(TenantScope::class)->count());
        Http::assertNothingSent();
    }

    // --- TenantUrlGenerator ---

    public function test_tenant_url_generator_dev_usa_frontend_url(): void
    {
        config()->set('app.frontend_url', 'http://localhost:5173');
        config()->set('tenant.local_subdomain', 'navalhadeouro');

        $url = app(TenantUrlGenerator::class)->frontend($this->tenant, '/login/google', ['token' => 't']);

        $this->assertSame('http://localhost:5173/login/google?token=t', $url);
    }

    public function test_tenant_url_generator_producao_usa_subdominio(): void
    {
        config()->set('tenant.local_subdomain', '');
        config()->set('tenant.domain', 'meudominio.com.br');
        config()->set('tenant.https', true);

        $t = $this->criarTenant('tenant-b', 'barberking');
        $url = app(TenantUrlGenerator::class)->frontend($t, '/conta');

        $this->assertSame('https://barberking.meudominio.com.br/conta', $url);
    }
}
