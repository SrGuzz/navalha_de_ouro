<?php

namespace Tests\Feature;

use App\Models\Cliente;
use App\Support\PhoneVerification\PhoneVerificationProvider;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\Event;
use Illuminate\Support\Facades\Http;
use Illuminate\Testing\TestResponse;
use Laravel\Sanctum\PersonalAccessToken;
use PHPUnit\Framework\Attributes\DataProvider;
use Tests\Feature\Concerns\ConfirmaEmailCliente;
use Tests\TestCase;

class GoogleClienteIdentidadeTest extends TestCase
{
    use ConfirmaEmailCliente;
    use RefreshDatabase;

    private array $perfilAtual = [];

    protected function setUp(): void
    {
        parent::setUp();
        config()->set('services.google.client_id', 'fake-client');
        config()->set('services.google.client_secret', 'fake-secret');
        config()->set('services.google.redirect', 'http://localhost/api/auth/google/callback');
        Http::preventStrayRequests();
        Http::fake([
            'https://oauth2.googleapis.com/token' => Http::response(['access_token' => 'fake-access-token']),
            'https://www.googleapis.com/oauth2/v3/userinfo' => fn () => Http::response($this->perfilAtual),
        ]);
    }

    private function callbackGoogle(array $perfil): TestResponse
    {
        $this->perfilAtual = $perfil;
        $inicio = $this->get('/api/auth/google/redirect')->assertRedirect()->headers->get('Location');
        parse_str((string) parse_url($inicio, PHP_URL_QUERY), $query);

        return $this->get('/api/auth/google/callback?'.http_build_query(['code' => 'fake-code', 'state' => $query['state']]));
    }

    private function perfilGoogle(array $alteracoes = []): array
    {
        return array_merge([
            'sub' => 'google-sub-vitima',
            'email' => 'vitima@example.com',
            'email_verified' => true,
            'name' => 'Pessoa legítima',
            'picture' => 'https://lh3.googleusercontent.com/a/foto-vitima',
        ], $alteracoes);
    }

    private function cadastrarComEmailConfirmado(): array
    {
        $this->mock(PhoneVerificationProvider::class)->shouldReceive('consumir')->andReturn(true);
        $email = 'atacante@example.com';
        $cadastro = $this->postJson('/api/auth/cliente/registrar', [
            'nome' => 'Conta do atacante', 'email' => $email, 'telefone' => '(11) 98712-4432',
            'cpf' => '52998224725', 'password' => 'senha-do-atacante',
            'verificationToken' => 'fake-phone-proof', 'emailVerificationToken' => $this->tokenEmailCliente($email),
        ])->assertCreated();

        return [Cliente::findOrFail($cadastro->json('cliente.id')), $cadastro->json('token')];
    }

    private function tokenDoRetorno(TestResponse $resposta): string
    {
        $resposta->assertRedirect();
        parse_str((string) parse_url($resposta->headers->get('Location'), PHP_URL_FRAGMENT), $fragmento);
        $this->assertArrayHasKey('token', $fragmento);

        return $fragmento['token'];
    }

    private function assertConflitoComConfirmacao(TestResponse $resposta): void
    {
        $resposta->assertRedirect();
        $retorno = $resposta->headers->get('Location');
        $this->assertSame('http://localhost:5173/login?erro=google_conflito_conta', explode('#', $retorno)[0]);
        $this->assertMatchesRegularExpression('/^vinculo=[A-Za-z0-9]{48}$/', (string) parse_url($retorno, PHP_URL_FRAGMENT));
    }

    public function test_conta_nova_grava_subject_confirmado_e_emite_token_utilizavel_sem_credenciais_herdadas(): void
    {
        $token = $this->tokenDoRetorno($this->callbackGoogle($this->perfilGoogle(['email' => ' VITIMA@EXAMPLE.COM '])));
        $cliente = Cliente::sole();
        $this->assertSame('google-sub-vitima', $cliente->google_sub);
        $this->assertSame('vitima@example.com', $cliente->email);
        $this->assertNotNull($cliente->email_verificado_em);
        $this->assertNull($cliente->password);
        $this->assertNull($cliente->telefone);
        $this->assertNull($cliente->cpf);
        $this->assertSame($cliente->id, PersonalAccessToken::findToken($token)->tokenable_id);
        $this->assertSame('cliente-google-v2', PersonalAccessToken::findToken($token)->name);
        $this->assertArrayNotHasKey('google_sub', $cliente->toArray());
        $this->assertFalse($cliente->isFillable('google_sub'));

        $this->withToken($token)->getJson('/api/auth/cliente/me')->assertOk()->assertJsonPath('id', $cliente->id)
            ->assertJsonMissingPath('google_sub')->assertJsonMissingPath('password');
    }

    public function test_email_confirmado_no_cadastro_tambem_nao_autoriza_associacao_automatica(): void
    {
        [$cliente, $token] = $this->cadastrarComEmailConfirmado();
        $antes = $cliente->fresh()->getRawOriginal();

        $this->assertConflitoComConfirmacao($this->callbackGoogle($this->perfilGoogle(['email' => $cliente->email])));

        $this->assertSame($antes, $cliente->fresh()->getRawOriginal());
        $this->assertDatabaseCount('personal_access_tokens', 1);
        $this->assertNotNull(PersonalAccessToken::findToken($token));
    }

    public function test_conta_google_legada_sem_subject_nao_e_inferida_por_foto_ou_ausencia_de_senha(): void
    {
        $cliente = $this->garantirCliente('legado', [
            'email' => 'vitima@example.com', 'foto_google_url' => 'https://lh3.googleusercontent.com/a/foto-antiga',
        ]);
        $antes = $cliente->fresh()->getRawOriginal();

        $this->assertConflitoComConfirmacao($this->callbackGoogle($this->perfilGoogle()));

        $this->assertSame($antes, $cliente->fresh()->getRawOriginal());
        $this->assertDatabaseCount('personal_access_tokens', 0);
    }

    public function test_subject_duravel_prevalece_apos_email_editado_e_nao_herda_outra_ficha(): void
    {
        $primeiroToken = $this->tokenDoRetorno($this->callbackGoogle($this->perfilGoogle()));
        $cliente = Cliente::sole();
        $this->withToken($primeiroToken)->patchJson('/api/auth/cliente/me', [
            'nome' => 'Nome local preservado', 'email' => 'outro-email@example.com', 'password' => 'senha-local-legitima',
        ])->assertOk();
        $hashLegitimo = $cliente->fresh()->password;
        $terceiro = $this->garantirCliente('outra-ficha', ['email' => 'vitima@example.com', 'password' => 'senha-terceiro']);
        $terceiroAntes = $terceiro->fresh()->getRawOriginal();
        $this->flushHeaders();
        $this->app['auth']->forgetGuards();

        $novoToken = $this->tokenDoRetorno($this->callbackGoogle($this->perfilGoogle()));

        $this->assertSame($cliente->id, PersonalAccessToken::findToken($novoToken)->tokenable_id);
        $this->assertSame('outro-email@example.com', $cliente->fresh()->email);
        $this->assertSame('Nome local preservado', $cliente->fresh()->nome);
        $this->assertSame($hashLegitimo, $cliente->fresh()->password);
        $this->assertSame('google-sub-vitima', $cliente->fresh()->google_sub);
        $this->assertSame($terceiroAntes, $terceiro->fresh()->getRawOriginal());
        $this->assertNotNull(PersonalAccessToken::findToken($primeiroToken));
        $this->assertDatabaseCount('clientes', 2);
    }

    public function test_outro_subject_nao_adota_conta_google_ja_vinculada_nem_revoga_sessao(): void
    {
        $token = $this->tokenDoRetorno($this->callbackGoogle($this->perfilGoogle()));
        $cliente = Cliente::sole();
        $antes = $cliente->getRawOriginal();

        $this->callbackGoogle($this->perfilGoogle(['sub' => 'outro-subject']))
            ->assertRedirect('http://localhost:5173/login?erro=google_conflito_conta');

        $this->assertSame($antes, $cliente->fresh()->getRawOriginal());
        $this->assertNotNull(PersonalAccessToken::findToken($token));
        $this->assertDatabaseCount('personal_access_tokens', 1);
    }

    public function test_mesmo_subject_e_email_criam_contas_independentes_por_tenant_do_state(): void
    {
        $tokenOrigem = $this->tokenDoRetorno($this->callbackGoogle($this->perfilGoogle()));
        $origem = Cliente::sole();
        $outra = $this->criarTenant('outro-tenant', 'outra');
        $this->comoTenant($outra);

        $tokenOutra = $this->tokenDoRetorno($this->callbackGoogle($this->perfilGoogle()));
        $clienteOutra = Cliente::sole();
        $this->assertNotSame($origem->id, $clienteOutra->id);
        $this->assertSame($outra->id, $clienteOutra->tenant_id);
        $this->assertSame($origem->google_sub, $clienteOutra->google_sub);
        $this->assertSame($origem->id, PersonalAccessToken::findToken($tokenOrigem)->tokenable_id);
        $this->assertSame($clienteOutra->id, PersonalAccessToken::findToken($tokenOutra)->tokenable_id);
        $this->withToken($tokenOrigem)->getJson('/api/auth/cliente/me')->assertUnauthorized();
    }

    public function test_subject_opaco_nao_e_normalizado_nem_aceito_pelo_patch_do_cliente(): void
    {
        $token = $this->tokenDoRetorno($this->callbackGoogle($this->perfilGoogle(['sub' => ' Subject-Case '])));
        $cliente = Cliente::sole();
        $this->withToken($token)->patchJson('/api/auth/cliente/me', [
            'nome' => $cliente->nome, 'email' => $cliente->email, 'google_sub' => 'injetado',
        ])->assertOk();
        $this->assertSame(' Subject-Case ', $cliente->fresh()->google_sub);
        $this->flushHeaders();
        $this->app['auth']->forgetGuards();

        $outroToken = $this->tokenDoRetorno($this->callbackGoogle($this->perfilGoogle([
            'sub' => ' subject-case ', 'email' => 'outro@example.com',
        ])));

        $this->assertNotSame($cliente->id, PersonalAccessToken::findToken($outroToken)->tokenable_id);
        $this->assertDatabaseCount('clientes', 2);
    }

    public function test_falha_ao_emitir_token_reverte_criacao_e_vinculo_google(): void
    {
        $evento = 'eloquent.creating: '.PersonalAccessToken::class;
        Event::listen($evento, function () {
            throw new \RuntimeException('Falha local simulada na emissão de sessão.');
        });
        try {
            $this->callbackGoogle($this->perfilGoogle())->assertServerError();
        } finally {
            Event::forget($evento);
        }

        $this->assertDatabaseCount('clientes', 0);
        $this->assertDatabaseCount('personal_access_tokens', 0);
    }

    public function test_limite_de_clientes_bloqueia_conta_nova_mas_preserva_login_vinculado(): void
    {
        $token = $this->tokenDoRetorno($this->callbackGoogle($this->perfilGoogle()));
        $cliente = Cliente::sole();
        $this->planoSaas(['max_clients' => 1]);

        $this->callbackGoogle($this->perfilGoogle(['sub' => 'novo-sub', 'email' => 'novo@example.com']))
            ->assertRedirect('http://localhost:5173/login?erro=limite_clientes');
        $novoToken = $this->tokenDoRetorno($this->callbackGoogle($this->perfilGoogle()));

        $this->assertSame($cliente->id, PersonalAccessToken::findToken($novoToken)->tokenable_id);
        $this->assertNotNull(PersonalAccessToken::findToken($token));
        $this->assertDatabaseCount('clientes', 1);
    }

    public function test_google_nao_adota_ficha_com_email_declarado_no_perfil_e_senha_de_terceiro(): void
    {
        [$cliente, $token] = $this->cadastrarComEmailConfirmado();
        $senha = $cliente->password;
        $this->withToken($token)->patchJson('/api/auth/cliente/me', [
            'nome' => $cliente->nome, 'email' => 'vitima@example.com', 'telefone' => $cliente->telefone,
        ])->assertOk();
        $this->assertNull($cliente->fresh()->email_verificado_em);
        $antes = $cliente->fresh()->getRawOriginal();
        $this->flushHeaders();
        $this->app['auth']->forgetGuards();

        $this->assertConflitoComConfirmacao($this->callbackGoogle($this->perfilGoogle()));

        $this->assertDatabaseCount('personal_access_tokens', 1);
        $this->assertSame($senha, $cliente->fresh()->password);
        $this->assertSame($antes, $cliente->fresh()->getRawOriginal());
        $this->assertNotNull(PersonalAccessToken::findToken($token));
        $this->assertNull($cliente->fresh()->foto_google_url);
        $this->assertDatabaseCount('clientes', 1);
    }

    public function test_google_nao_confia_em_timestamp_legado_preservado_pela_rota_generica(): void
    {
        [$cliente, $token] = $this->cadastrarComEmailConfirmado();
        $this->assertNotNull($cliente->email_verificado_em);
        $this->withToken($token)->patchJson('/api/clientes/'.$cliente->id, ['email' => 'vitima@example.com'])->assertOk();
        // Caracteriza o escritor legado: o timestamp agora aponta para o endereço anterior.
        $this->assertNotNull($cliente->fresh()->email_verificado_em);
        $antes = $cliente->fresh()->getRawOriginal();
        $this->flushHeaders();
        $this->app['auth']->forgetGuards();

        $this->assertConflitoComConfirmacao($this->callbackGoogle($this->perfilGoogle()));

        $this->assertDatabaseCount('personal_access_tokens', 1);
        $this->assertSame($antes, $cliente->fresh()->getRawOriginal());
        $this->assertNotNull(PersonalAccessToken::findToken($token));
        $this->assertNull($cliente->fresh()->foto_google_url);
    }

    public function test_emails_duplicados_ignorando_caixa_nao_escolhem_uma_ficha_arbitraria(): void
    {
        $this->garantirCliente('primeiro', ['email' => 'vitima@example.com', 'password' => 'senha-primeira']);
        $this->garantirCliente('segundo', ['email' => 'Vitima@Example.com', 'password' => 'senha-segunda']);

        $this->callbackGoogle($this->perfilGoogle())->assertRedirect('http://localhost:5173/login?erro=google_conflito_conta');

        $this->assertDatabaseCount('personal_access_tokens', 0);
        $this->assertDatabaseCount('clientes', 2);
    }

    public static function claimsInvalidas(): array
    {
        return [
            'verificacao ausente' => [['email_verified' => null]],
            'verificacao textual' => [['email_verified' => 'true']],
            'verificacao numerica' => [['email_verified' => 1]],
            'subject ausente' => [['sub' => null]],
            'subject vazio' => [['sub' => '']],
            'subject numerico' => [['sub' => 123]],
            'subject apenas espacos' => [['sub' => '   ']],
            'subject muito longo' => [['sub' => str_repeat('s', 256)]],
            'subject array' => [['sub' => ['invalido']]],
            'email ausente' => [['email' => null]],
            'email invalido' => [['email' => 'nao e email']],
            'email muito longo' => [['email' => str_repeat('a', 110).'@example.com']],
            'email array' => [['email' => ['vitima@example.com']]],
        ];
    }

    #[DataProvider('claimsInvalidas')]
    public function test_recusa_claims_google_sem_prova_estrita(array $alteracoes): void
    {
        $this->callbackGoogle($this->perfilGoogle($alteracoes))->assertRedirect('http://localhost:5173/login?erro=google');

        $this->assertDatabaseCount('clientes', 0);
        $this->assertDatabaseCount('personal_access_tokens', 0);
    }
}
