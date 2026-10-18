<?php

namespace Tests\Feature;

use App\Enums\UserType;
use App\Http\Controllers\SeoController;
use App\Models\Cliente;
use App\Models\Organization;
use App\Models\OrganizationLoginBinding as Binding;
use App\Models\OrganizationLoginExchange as Exchange;
use App\Models\OrganizationLoginGroup as Group;
use App\Models\OrganizationLoginSession as Family;
use App\Models\PasswordReset;
use App\Models\Tenant;
use App\Models\User;
use App\Support\Auth\LoginRede;
use App\Support\Auth\PasswordResetService;
use App\Support\CurrentTenant;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Hash;
use Illuminate\Support\Facades\Http;
use Laravel\Sanctum\PersonalAccessToken;
use Spatie\Permission\Models\Role;
use Symfony\Component\HttpKernel\Exception\HttpException;
use Tests\TestCase;

class LoginRedeTest extends TestCase
{
    use RefreshDatabase;

    private Tenant $b;

    private User $aUser;

    private User $bUser;

    private User $platform;

    private Organization $org;

    private Group $group;

    private string $root;

    private string $platformPat;

    protected function setUp(): void
    {
        parent::setUp();
        Http::preventStrayRequests();
        config(['tenant.domain' => 'navalha.test', 'tenant.platform_host' => 'app.navalha.test',
            'tenant.local_subdomain' => null, 'tenant.https' => true, 'sanctum.expiration' => 10080]);
        $this->b = $this->criarTenant('filial', 'filial');
        $this->org = Organization::create(['nome' => 'Rede', 'status' => 'active']);
        foreach ([$this->tenant, $this->b] as $t) {
            $t->forceFill(['organization_id' => $this->org->id])->save();
        }
        $this->aUser = $this->user($this->tenant, 'dono');
        $this->bUser = $this->user($this->b, 'gerente');
        $this->group = Group::create(['organization_id' => $this->org->id, 'nome' => 'Pessoa comprovada']);
        foreach ([$this->aUser, $this->bUser] as $u) {
            $this->bind($u);
        }
        $this->root = $this->aUser->createToken('spa')->plainTextToken;
        app(CurrentTenant::class)->forget();
        $this->platform = new User;
        $this->platform->forceFill(['name' => 'Admin local', 'email' => 'admin@plataforma.test',
            'password' => 'senha-ficticia', 'user_type' => UserType::PlatformAdmin, 'tenant_id' => null])->saveQuietly();
        $this->platformPat = $this->platform->createToken('platform')->plainTextToken;
    }

    private function user(Tenant $tenant, string $role): User
    {
        return app(CurrentTenant::class)->run($tenant, function () use ($role) {
            Role::findOrCreate($role, 'web');
            $u = User::factory()->create(['email' => 'mesma@pessoa.test', 'password' => 'senha-antiga']);
            $u->syncRoles([$role]);

            return $u;
        });
    }

    private function bind(User $u): Binding
    {
        return Binding::create(['organization_id' => $this->org->id, 'group_id' => $this->group->id,
            'tenant_id' => $u->tenant_id, 'user_id' => $u->id, 'granted_by' => 'fixture', 'granted_at' => now(),
            'evidencia' => 'Comprovação administrativa local fictícia.']);
    }

    private function api(Tenant|string $tenant, string $method, string $path, array $data = [], ?string $pat = null)
    {
        app(CurrentTenant::class)->forget();
        app('auth')->forgetGuards();
        $host = $tenant instanceof Tenant ? $tenant->subdomain.'.navalha.test' : $tenant;

        return $this->json($method, 'https://'.$host.$path, $data, $pat ? ['Authorization' => 'Bearer '.$pat] : []);
    }

    private function pending(): array
    {
        $state = LoginRede::random();
        $intent = LoginRede::random();
        $verifier = LoginRede::random();
        $r = $this->api($this->b, 'POST', '/api/auth/rede/iniciar', [
            'origemUnidadeId' => $this->tenant->id, 'intencao' => $intent, 'state' => $state,
            'codeChallenge' => LoginRede::base64url(hash('sha256', $verifier, true)), 'codeChallengeMethod' => 'S256',
        ])->assertCreated()->assertHeader('Referrer-Policy', 'no-referrer');

        return ['transacaoId' => $r->json('transacaoId'), 'intencao' => $intent, 'state' => $state,
            'destinoUnidadeId' => $this->b->id, 'codeVerifier' => $verifier];
    }

    private function authorized(?string $pat = null): array
    {
        $p = $this->pending();
        $r = $this->api($this->tenant, 'POST', '/api/auth/rede/autorizar', $p, $pat ?? $this->root)->assertOk();
        $url = $r->json('callbackUrl');
        $this->assertSame('https://filial.navalha.test/admin/rede/retorno.html', explode('#', $url)[0]);
        parse_str(parse_url($url, PHP_URL_FRAGMENT), $fragment);
        $this->assertSame(['transacaoId', 'codigo', 'state'], array_keys($fragment));

        return $p + $fragment;
    }

    private function switched(): string
    {
        return $this->api($this->b, 'POST', '/api/auth/rede/trocar', $this->authorized())->assertOk()->json('token');
    }

    public function test_emite_token_local_com_perfil_destino_expiracao_ancorada_e_codigo_uso_unico(): void
    {
        $p = $this->authorized();
        $e = Exchange::findOrFail($p['transacaoId']);
        $this->assertNotSame($p['codigo'], $e->code_hash);
        $this->assertSame(hash('sha256', $p['codigo']), $e->code_hash);
        $r = $this->api($this->b, 'POST', '/api/auth/rede/trocar', $p)->assertOk()->assertJsonPath('user.perfil', 'gerente');
        $pat = PersonalAccessToken::findToken($r->json('token'));
        $this->assertSame((string) $this->bUser->id, (string) $pat->tokenable_id);
        $this->assertTrue($pat->expires_at->lessThanOrEqualTo(PersonalAccessToken::findToken($this->root)->created_at->addMinutes(10080)));
        $this->api($this->b, 'GET', '/api/auth/me', [], $r->json('token'))->assertOk()->assertJsonPath('perfil', 'gerente');
        $this->api($this->tenant, 'GET', '/api/auth/me', [], $r->json('token'))->assertUnauthorized();
        $this->api($this->b, 'POST', '/api/auth/rede/trocar', $p)->assertUnprocessable()->assertJsonPath('code', 'login_rede_transacao_invalida');
        $this->assertSame(1, PersonalAccessToken::where('name', 'spa-rede')->count());
    }

    public function test_mesmo_email_sem_vinculo_nao_concede_acesso(): void
    {
        Binding::where('user_id', $this->bUser->id)->delete();
        $this->api($this->tenant, 'POST', '/api/auth/rede/autorizar', $this->pending(), $this->root)
            ->assertForbidden()->assertJsonPath('code', 'login_rede_acesso_negado');
        $this->assertSame(0, Family::count());
    }

    public function test_pkce_state_intencao_destino_e_host_errados_negam_sem_consumir(): void
    {
        $p = $this->pending();
        foreach (['intencao', 'state', 'destinoUnidadeId'] as $field) {
            $this->api($this->tenant, 'POST', '/api/auth/rede/autorizar', array_replace($p, [$field => LoginRede::random()]), $this->root)->assertUnprocessable();
        }
        $p = $this->authorized();
        foreach (['codigo', 'state', 'codeVerifier'] as $field) {
            $this->api($this->b, 'POST', '/api/auth/rede/trocar', array_replace($p, [$field => LoginRede::random()]))->assertUnprocessable();
        }
        $this->api($this->tenant, 'POST', '/api/auth/rede/trocar', $p)->assertForbidden();
        $this->api($this->b, 'POST', '/api/auth/rede/trocar', $p)->assertOk();
    }

    public function test_ttl_total_nao_renova_na_autorizacao(): void
    {
        $this->freezeTime();
        $p = $this->pending();
        $this->travel(59)->seconds();
        $r = $this->api($this->tenant, 'POST', '/api/auth/rede/autorizar', $p, $this->root)->assertOk();
        parse_str(parse_url($r->json('callbackUrl'), PHP_URL_FRAGMENT), $fragment);
        $this->travel(2)->seconds();
        $this->api($this->b, 'POST', '/api/auth/rede/trocar', $p + $fragment)->assertUnprocessable();
    }

    public function test_raiz_sem_prazo_e_onboarding_nao_iniciam_familia(): void
    {
        config(['sanctum.expiration' => 0]);
        $this->api($this->tenant, 'POST', '/api/auth/rede/autorizar', $this->pending(), $this->root)
            ->assertForbidden()->assertJsonPath('code', 'login_rede_indisponivel');
        config(['sanctum.expiration' => 10080]);
        $pat = $this->aUser->createToken('onboarding-handoff')->plainTextToken;
        $this->api($this->tenant, 'POST', '/api/auth/rede/autorizar', $this->pending(), $pat)->assertUnauthorized();
        $this->assertSame(0, Family::count());
    }

    public function test_descartar_apaga_so_token_recusado_e_logout_derivado_fecha_familia(): void
    {
        $first = $this->switched();
        $second = $this->switched();
        $this->api($this->b, 'POST', '/api/auth/rede/descartar', [], $second)->assertNoContent();
        $this->api($this->b, 'GET', '/api/auth/me', [], $first)->assertOk();
        $this->assertNull(Family::first()->revoked_at);
        $this->api($this->b, 'POST', '/api/auth/logout', [], $first)->assertNoContent();
        $this->api($this->tenant, 'GET', '/api/auth/me', [], $this->root)->assertUnauthorized();
        $this->assertNotNull(Family::first()->revoked_at);
    }

    public function test_logout_raiz_revoga_derivadas_mas_preserva_login_independente(): void
    {
        $independent = $this->bUser->createToken('spa')->plainTextToken;
        $derived = $this->switched();
        $this->api($this->tenant, 'POST', '/api/auth/logout', [], $this->root)->assertNoContent();
        $this->api($this->b, 'GET', '/api/auth/me', [], $derived)->assertUnauthorized();
        $this->api($this->b, 'GET', '/api/auth/me', [], $independent)->assertOk();
    }

    public function test_logout_derivado_com_billing_bloqueado_encerra_familia_sem_ressuscitar_apos_regularizar(): void
    {
        $derived = $this->switched();
        $second = $this->switched();
        $this->b->forceFill(['saas_gerenciado_em' => now()])->save();
        $this->api($this->b, 'GET', '/api/auth/me', [], $derived)->assertUnauthorized();
        $this->api($this->b, 'GET', '/api/billing', [], $derived)->assertUnauthorized();
        $this->api($this->b, 'POST', '/api/auth/logout', [], $derived)->assertNoContent();
        $this->assertNotNull(Family::firstOrFail()->revoked_at);
        $this->assertNull(PersonalAccessToken::findToken($this->root));
        $this->b->forceFill(['saas_gerenciado_em' => null])->save();
        $this->api($this->tenant, 'GET', '/api/auth/me', [], $this->root)->assertUnauthorized();
        $this->api($this->b, 'GET', '/api/auth/me', [], $derived)->assertUnauthorized();
        $this->api($this->b, 'GET', '/api/auth/me', [], $second)->assertUnauthorized();
    }

    public function test_descarte_com_billing_bloqueado_apaga_apenas_pat_recusado(): void
    {
        $accepted = $this->switched();
        $rejected = $this->switched();
        // The source participant's gate also denies ordinary derived requests.
        $this->tenant->forceFill(['saas_gerenciado_em' => now()])->save();
        $this->api($this->b, 'GET', '/api/auth/me', [], $accepted)->assertUnauthorized();
        $this->api($this->b, 'POST', '/api/auth/rede/descartar', [], $rejected)->assertNoContent();
        $this->assertNull(Family::firstOrFail()->revoked_at);
        $this->assertNotNull(PersonalAccessToken::findToken($this->root));
        $this->assertNotNull(PersonalAccessToken::findToken($accepted));
        $this->assertNull(PersonalAccessToken::findToken($rejected));
        $this->tenant->forceFill(['saas_gerenciado_em' => null])->save();
        $this->api($this->b, 'GET', '/api/auth/me', [], $accepted)->assertOk();
        $this->api($this->tenant, 'GET', '/api/auth/me', [], $this->root)->assertOk();
        $this->api($this->b, 'GET', '/api/auth/me', [], $rejected)->assertUnauthorized();
    }

    public function test_excecao_de_encerramento_nao_aceita_outro_tenant_host_ou_outra_rota(): void
    {
        $derived = $this->switched();
        $this->b->forceFill(['saas_gerenciado_em' => now()])->save();
        $this->api($this->tenant, 'POST', '/api/auth/logout', [], $derived)->assertUnauthorized();
        $this->api('filial.alias.navalha.test', 'POST', '/api/auth/logout', [], $derived)->assertUnauthorized();
        $this->api('filial.alias.navalha.test', 'POST', '/api/auth/rede/descartar', [], $derived)->assertUnauthorized();
        $this->api($this->b, 'PATCH', '/api/auth/me/preferencias', ['temaPainel' => 'claro'], $derived)->assertUnauthorized();
        $this->api($this->b, 'POST', '/api/auth/cliente/logout', [], $derived)->assertUnauthorized();
        $this->assertNull(Family::firstOrFail()->revoked_at);
        $this->assertNotNull(PersonalAccessToken::findToken($derived));
    }

    public function test_logout_cliente_recusa_user_derivado_e_preserva_logout_do_cliente(): void
    {
        $derived = $this->switched();
        $this->api($this->b, 'POST', '/api/auth/cliente/logout', [], $derived)->assertForbidden();
        $this->assertNotNull(PersonalAccessToken::findToken($derived));
        $this->assertNull(Family::firstOrFail()->revoked_at);
        $cliente = app(CurrentTenant::class)->run($this->b, fn () => Cliente::factory()->create());
        $clientPat = $cliente->createToken('cliente')->plainTextToken;
        $this->api($this->b, 'POST', '/api/auth/cliente/logout', [], $clientPat)->assertNoContent();
        $this->assertNull(PersonalAccessToken::findToken($clientPat));
        $this->api($this->b, 'GET', '/api/auth/me', [], $derived)->assertOk();
    }

    public function test_self_password_preserva_apenas_sessao_local_bloqueada_para_rede(): void
    {
        $derived = $this->switched();
        $this->api($this->tenant, 'PATCH', '/api/usuarios/'.$this->aUser->id, [
            'nome' => $this->aUser->name, 'email' => $this->aUser->email, 'perfil' => 'dono', 'senha' => 'nova-senha-123',
        ], $this->root)->assertOk();
        $this->api($this->tenant, 'GET', '/api/auth/me', [], $this->root)->assertOk();
        $this->api($this->b, 'GET', '/api/auth/me', [], $derived)->assertUnauthorized();
        $this->assertSame(0, Binding::whereNotNull('revoked_at')->count());
        $this->api($this->tenant, 'POST', '/api/auth/rede/autorizar', $this->pending(), $this->root)->assertUnauthorized();
        $fresh = $this->api($this->tenant, 'POST', '/api/auth/login', ['email' => $this->aUser->email, 'password' => 'nova-senha-123'])->assertOk()->json('token');
        $this->authorized($fresh);
        $this->assertSame(2, Family::count());
    }

    public function test_admin_local_resetando_outro_gestor_revoga_ponte_permanentemente(): void
    {
        $derived = $this->switched();
        $admin = app(CurrentTenant::class)->run($this->tenant, function () {
            $u = User::factory()->create();
            $u->syncRoles(['dono']);

            return $u;
        });
        $this->api($this->tenant, 'PATCH', '/api/usuarios/'.$this->aUser->id, [
            'nome' => $this->aUser->name, 'email' => $this->aUser->email, 'perfil' => 'dono', 'senha' => 'senha-do-ator',
        ], $admin->createToken('spa')->plainTextToken)->assertOk();
        $this->api($this->b, 'GET', '/api/auth/me', [], $derived)->assertUnauthorized();
        $this->assertNotNull(Binding::where('user_id', $this->aUser->id)->first()->revoked_at);
        $fresh = $this->api($this->tenant, 'POST', '/api/auth/login', ['email' => $this->aUser->email, 'password' => 'senha-do-ator'])->assertOk()->json('token');
        $this->api($this->tenant, 'POST', '/api/auth/rede/autorizar', $this->pending(), $fresh)->assertForbidden();
    }

    public function test_email_alterado_revoga_vinculo_mesmo_pelo_proprio_usuario(): void
    {
        $this->switched();
        $this->api($this->tenant, 'PATCH', '/api/usuarios/'.$this->aUser->id, [
            'nome' => $this->aUser->name, 'email' => 'novo@pessoa.test', 'perfil' => 'dono',
        ], $this->root)->assertOk();
        $this->assertNotNull(Binding::where('user_id', $this->aUser->id)->first()->revoked_at);
        $this->assertNotNull(Family::first()->revoked_at);
    }

    public function test_reset_por_link_fecha_familia_e_mantem_binding(): void
    {
        $derived = $this->switched();
        app(CurrentTenant::class)->run($this->tenant, fn () => PasswordReset::create([
            'guard' => 'user', 'email' => $this->aUser->email, 'token_hash' => Hash::make('token-local-ficticio'), 'expires_at' => now()->addHour(),
        ]));
        app(PasswordResetService::class)->reset($this->tenant, 'user', $this->aUser->email, 'token-local-ficticio', 'senha-link-nova');
        $this->api($this->b, 'GET', '/api/auth/me', [], $derived)->assertUnauthorized();
        $this->assertSame(0, Binding::whereNotNull('revoked_at')->count());
        $this->assertNotNull(Family::first()->revoked_at);
    }

    public function test_status_off_on_sem_request_nao_ressuscita_familia(): void
    {
        $derived = $this->switched();
        foreach (['suspend', 'activate'] as $action) {
            $this->api('app.navalha.test', 'POST', '/api/platform/tenants/'.$this->b->id.'/'.$action, [], $this->platformPat)->assertOk();
        }
        $this->api($this->b, 'GET', '/api/auth/me', [], $derived)->assertUnauthorized();
        $this->api($this->tenant, 'POST', '/api/auth/rede/autorizar', $this->pending(), $this->root)->assertUnauthorized();
    }

    public function test_plataforma_revoga_binding_e_regrant_gera_outro_id_sem_reabrir_familia(): void
    {
        $derived = $this->switched();
        $b = Binding::where('user_id', $this->bUser->id)->first();
        $base = '/api/platform/organizations/'.$this->org->id.'/login-gestores/'.$this->group->id.'/vinculos';
        $this->api('app.navalha.test', 'DELETE', $base.'/'.$b->id, [], $this->platformPat)->assertNoContent();
        $r = $this->api('app.navalha.test', 'POST', $base, ['tenantId' => $this->b->id, 'userId' => (string) $this->bUser->id,
            'evidencia' => 'Identidade novamente comprovada localmente.'], $this->platformPat)->assertCreated();
        $this->assertNotSame($b->id, $r->json('id'));
        $this->api($this->b, 'GET', '/api/auth/me', [], $derived)->assertUnauthorized();
        $this->assertNotNull(Family::first()->revoked_at);
    }

    public function test_rede_off_on_revoga_bindings_e_detach_reattach_nao_restaura(): void
    {
        $derived = $this->switched();
        $base = '/api/platform/organizations/'.$this->org->id;
        foreach (['disabled', 'active'] as $status) {
            $this->api('app.navalha.test', 'PATCH', $base, ['status' => $status], $this->platformPat)->assertOk();
        }
        $this->assertSame(2, Binding::whereNotNull('revoked_at')->count());
        $this->api($this->b, 'GET', '/api/auth/me', [], $derived)->assertUnauthorized();
    }

    public function test_gestao_exige_plataforma_org_correta_e_evidencia_sem_segredos(): void
    {
        $base = '/api/platform/organizations/'.$this->org->id.'/login-gestores';
        $this->api('app.navalha.test', 'GET', $base.'/usuarios?tenantId='.$this->b->id, [], $this->platformPat)
            ->assertOk()->assertJsonPath('usuarios.0.id', (string) $this->bUser->id)->assertJsonMissingPath('usuarios.0.password');
        $this->api('app.navalha.test', 'POST', $base.'/'.$this->group->id.'/vinculos', ['tenantId' => $this->b->id, 'userId' => (string) $this->bUser->id], $this->platformPat)->assertUnprocessable();
        $this->api('app.navalha.test', 'GET', $base, [], $this->root)->assertForbidden();
        $other = Organization::create(['nome' => 'Outra', 'status' => 'active']);
        $this->api('app.navalha.test', 'GET', '/api/platform/organizations/'.$other->id.'/login-gestores/'.$this->group->id, [], $this->platformPat)->assertNotFound();
    }

    public function test_cliente_e_perfil_sem_gestao_nao_autorizam_e_billing_e_revalidado(): void
    {
        $p = $this->pending();
        $cliente = app(CurrentTenant::class)->run($this->tenant, fn () => Cliente::factory()->create());
        $this->api($this->tenant, 'POST', '/api/auth/rede/autorizar', $p, $cliente->createToken('cliente')->plainTextToken)->assertForbidden();
        $this->b->forceFill(['saas_gerenciado_em' => now()])->save();
        $this->api($this->tenant, 'POST', '/api/auth/rede/autorizar', $p, $this->root)->assertForbidden()->assertJsonPath('code', 'subscription_inactive');
    }

    public function test_documentos_canonicos_privados_e_aliases_negados(): void
    {
        $path = tempnam(sys_get_temp_dir(), 'login-rede-html');
        file_put_contents($path, '<!doctype html><html><head></head><body><div id="root"></div></body></html>');
        config(['seo.spa_index' => $path]);
        try {
            foreach (['iniciar', 'autorizar', 'retorno'] as $action) {
                $this->api($this->b, 'GET', '/admin/rede/'.$action.'.html')->assertOk()->assertHeader('Referrer-Policy', 'no-referrer')
                    ->assertHeader('X-Robots-Tag', 'noindex, nofollow')->assertHeader('Cache-Control', 'no-store, private');
                $this->api($this->b, 'GET', '/admin/rede/'.$action)->assertNotFound();
                // Test helper trims trailing slashes; exercise the actual URI.
                $request = Request::create('https://filial.navalha.test/admin/rede/'.$action.'.html/');
                try {
                    app(SeoController::class)->spa($request);
                    $this->fail('Alias com barra foi aceito.');
                } catch (HttpException $e) {
                    $this->assertSame(404, $e->getStatusCode());
                }
                $this->api('app.navalha.test', 'GET', '/admin/rede/'.$action.'.html')->assertNotFound();
            }
        } finally {
            unlink($path);
        }
    }

    public function test_detach_reattach_nao_restaura_binding_nem_sessao(): void
    {
        $derived = $this->switched();
        $base = '/api/platform/organizations/'.$this->org->id;
        $this->api('app.navalha.test', 'DELETE', $base.'/units/'.$this->b->id, [], $this->platformPat)->assertOk();
        $this->api('app.navalha.test', 'POST', $base.'/units', ['tenantId' => $this->b->id], $this->platformPat)->assertOk();
        $this->assertNotNull(Binding::where('user_id', $this->bUser->id)->first()->revoked_at);
        $this->api($this->b, 'GET', '/api/auth/me', [], $derived)->assertUnauthorized();
    }

    public function test_troca_encadeada_nao_reancora_e_revogacao_intermediaria_fecha_toda_familia(): void
    {
        $derived = $this->switched();
        $c = $this->criarTenant('terceira', 'terceira');
        $c->forceFill(['organization_id' => $this->org->id])->save();
        $cUser = $this->user($c, 'dono');
        $this->bind($cUser);
        $state = LoginRede::random();
        $intent = LoginRede::random();
        $verifier = LoginRede::random();
        $p = $this->api($c, 'POST', '/api/auth/rede/iniciar', ['origemUnidadeId' => $this->b->id,
            'state' => $state, 'intencao' => $intent, 'codeChallenge' => LoginRede::base64url(hash('sha256', $verifier, true)),
            'codeChallengeMethod' => 'S256'])->assertCreated()->json();
        $r = $this->api($this->b, 'POST', '/api/auth/rede/autorizar', ['transacaoId' => $p['transacaoId'],
            'destinoUnidadeId' => $c->id, 'state' => $state, 'intencao' => $intent], $derived)->assertOk();
        parse_str(parse_url($r->json('callbackUrl'), PHP_URL_FRAGMENT), $fragment);
        $third = $this->api($c, 'POST', '/api/auth/rede/trocar', $fragment + ['codeVerifier' => $verifier])->assertOk()->json('token');
        $this->assertSame(1, Family::count());
        $this->assertSame(PersonalAccessToken::findToken($derived)->login_rede_session_id, PersonalAccessToken::findToken($third)->login_rede_session_id);
        app(CurrentTenant::class)->run($this->b, fn () => $this->bUser->encerrarSessoes());
        $this->api($c, 'GET', '/api/auth/me', [], $third)->assertUnauthorized();
        $this->api($this->tenant, 'POST', '/api/auth/rede/autorizar', $this->pending(), $this->root)->assertUnauthorized();
    }

    public function test_expiracao_e_perfil_sao_relidos_antes_consumo_e_cada_request(): void
    {
        $p = $this->authorized();
        $root = PersonalAccessToken::findToken($this->root);
        $root->forceFill(['expires_at' => now()->subSecond()])->save();
        $this->api($this->b, 'POST', '/api/auth/rede/trocar', $p)->assertUnauthorized();
        $this->assertNull(Exchange::findOrFail($p['transacaoId'])->consumed_at);
        $root->forceFill(['expires_at' => now()->addHour()])->save();
        $derived = $this->api($this->b, 'POST', '/api/auth/rede/trocar', $p)->assertOk()->json('token');
        Role::findOrCreate('barbeiro', 'web');
        $this->bUser->syncRoles(['barbeiro']);
        $this->api($this->b, 'GET', '/api/auth/me', [], $derived)->assertUnauthorized();
        $this->assertNotNull(Exchange::findOrFail($p['transacaoId'])->consumed_at);
    }
}
