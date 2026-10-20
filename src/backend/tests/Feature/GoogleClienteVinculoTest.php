<?php

namespace Tests\Feature;

use App\Models\Cliente;
use App\Models\User;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Cache;
use Illuminate\Support\Facades\Event;
use Illuminate\Support\Facades\Http;
use Laravel\Sanctum\PersonalAccessToken;
use PHPUnit\Framework\Attributes\DataProvider;
use Tests\TestCase;

class GoogleClienteVinculoTest extends TestCase
{
    use RefreshDatabase;

    protected function setUp(): void
    {
        parent::setUp();
        config()->set('services.google.client_id', 'fake-client');
        config()->set('services.google.client_secret', 'fake-secret');
        config()->set('services.google.redirect', 'http://localhost/api/auth/google/callback');
        Http::preventStrayRequests();
        Http::fake([
            'https://oauth2.googleapis.com/token' => Http::response(['access_token' => 'fake-access-token']),
            'https://www.googleapis.com/oauth2/v3/userinfo' => Http::response([
                'sub' => 'subject-confirmado', 'email' => ' LOCAL@example.com ', 'email_verified' => true,
                'name' => 'Nome Google', 'picture' => 'https://lh3.googleusercontent.com/a/foto-google',
            ]),
        ]);
    }

    private function clienteLocal(): Cliente
    {
        return $this->garantirCliente('local', [
            'email' => 'local@example.com', 'password' => 'senha-local-segura', 'nome' => 'Nome local',
            'telefone' => '(11) 98712-4432', 'cpf' => '52998224725', 'creditos' => 12,
        ]);
    }

    private function retornoGoogle(): string
    {
        $inicio = $this->get('/api/auth/google/redirect')->assertRedirect()->headers->get('Location');
        parse_str((string) parse_url($inicio, PHP_URL_QUERY), $query);

        return $this->get('/api/auth/google/callback?'.http_build_query(['code' => 'fake-code', 'state' => $query['state']]))
            ->assertRedirect()->headers->get('Location');
    }

    private function desafio(): string
    {
        $retorno = $this->retornoGoogle();
        $this->assertSame('http://localhost:5173/login', strtok($retorno, '?'));
        $this->assertSame('erro=google_conflito_conta', parse_url($retorno, PHP_URL_QUERY));
        parse_str((string) parse_url($retorno, PHP_URL_FRAGMENT), $fragmento);
        $this->assertArrayHasKey('vinculo', $fragmento);
        $this->assertMatchesRegularExpression('/^[A-Za-z0-9]{48}$/', $fragmento['vinculo']);
        $this->assertArrayNotHasKey('token', $fragmento);

        return $fragmento['vinculo'];
    }

    private function dados(string $codigo, array $alteracoes = []): array
    {
        return array_merge(['codigo' => $codigo, 'identificador' => 'local@example.com', 'password' => 'senha-local-segura'], $alteracoes);
    }

    public function test_exige_confirmacao_local_e_vincula_somente_subject_preservando_perfil_e_sessoes(): void
    {
        $cliente = $this->clienteLocal();
        $sessao = $cliente->createToken('cliente-spa')->plainTextToken;
        $antes = $cliente->fresh()->getRawOriginal();
        $codigo = $this->desafio();
        $this->assertSame($antes, $cliente->fresh()->getRawOriginal());
        $this->assertDatabaseCount('personal_access_tokens', 1);

        $resposta = $this->postJson('/api/auth/cliente/google/vincular', $this->dados($codigo))->assertOk()
            ->assertJsonPath('cliente.id', $cliente->id)->assertJsonMissingPath('cliente.google_sub')->assertJsonMissingPath('cliente.password');
        $depois = $cliente->fresh()->getRawOriginal();
        unset($antes['google_sub'], $antes['updated_at'], $depois['google_sub'], $depois['updated_at']);
        $this->assertSame($antes, $depois);
        $this->assertSame('subject-confirmado', $cliente->fresh()->google_sub);
        $novoToken = PersonalAccessToken::findToken($resposta->json('token'));
        $this->assertSame('cliente-google-v2', $novoToken->name);
        $this->assertSame($cliente->id, $novoToken->tokenable_id);
        $this->assertNotNull(PersonalAccessToken::findToken($sessao));
        $this->withToken($resposta->json('token'))->getJson('/api/auth/cliente/me')->assertOk()->assertJsonPath('id', $cliente->id);
    }

    public function test_vinculo_por_telefone_e_login_seguinte_reutilizam_subject_sem_retrocar_email(): void
    {
        $cliente = $this->clienteLocal();
        $this->postJson('/api/auth/cliente/google/vincular', $this->dados($this->desafio(), ['identificador' => '11987124432']))->assertOk();
        $cliente->update(['email' => 'email-editado@example.com']);

        $retorno = $this->retornoGoogle();
        parse_str((string) parse_url($retorno, PHP_URL_FRAGMENT), $fragmento);
        $this->assertSame($cliente->id, PersonalAccessToken::findToken($fragmento['token'])->tokenable_id);
        $this->assertSame('email-editado@example.com', $cliente->fresh()->email);
        $this->assertDatabaseCount('clientes', 1);
    }

    public static function provasInvalidas(): array
    {
        return [
            'senha errada' => [['password' => 'senha-incorreta']],
            'identificador errado' => [['identificador' => 'outra@example.com']],
            'codigo desconhecido' => [['codigo' => str_repeat('x', 48)]],
        ];
    }

    #[DataProvider('provasInvalidas')]
    public function test_prova_invalida_nao_altera_nem_autentica(array $alteracoes): void
    {
        $cliente = $this->clienteLocal();
        $codigo = $this->desafio();
        $antes = $cliente->fresh()->getRawOriginal();
        $this->postJson('/api/auth/cliente/google/vincular', $this->dados($codigo, $alteracoes))->assertUnprocessable();
        $this->assertSame($antes, $cliente->fresh()->getRawOriginal());
        $this->assertDatabaseCount('personal_access_tokens', 0);
    }

    public function test_senha_errada_permite_corrigir_mas_sucesso_consume_desafio(): void
    {
        $this->clienteLocal();
        $dados = $this->dados($this->desafio());
        $this->postJson('/api/auth/cliente/google/vincular', array_replace($dados, ['password' => 'errada']))->assertUnprocessable();
        $this->postJson('/api/auth/cliente/google/vincular', $dados)->assertOk();
        $this->postJson('/api/auth/cliente/google/vincular', $dados)->assertUnprocessable();
        $this->assertDatabaseCount('personal_access_tokens', 1);
    }

    public function test_desafio_expirado_e_recusado(): void
    {
        $cliente = $this->clienteLocal();
        $codigo = $this->desafio();
        $this->travel(11)->minutes();
        $this->postJson('/api/auth/cliente/google/vincular', $this->dados($codigo))->assertUnprocessable();
        $this->assertNull($cliente->fresh()->google_sub);
        $this->assertDatabaseCount('personal_access_tokens', 0);
    }

    public function test_desafio_nao_transfere_prova_entre_tenants_ou_contas_com_mesma_senha(): void
    {
        $origem = $this->clienteLocal();
        $codigo = $this->desafio();
        $outra = $this->criarTenant('outra-unidade', 'outra');
        $this->comoTenant($outra);
        $clienteOutra = $this->garantirCliente('outro', ['email' => 'local@example.com', 'password' => 'senha-local-segura']);
        $this->postJson('/api/auth/cliente/google/vincular', $this->dados($codigo))->assertUnprocessable();
        $this->assertNull($clienteOutra->fresh()->google_sub);
        $this->comoTenant($this->tenant);
        $this->assertNull($origem->fresh()->google_sub);
        $this->postJson('/api/auth/cliente/google/vincular', $this->dados($codigo))->assertOk();
    }

    public static function mudancasDuranteDesafio(): array
    {
        return [
            'email' => [['email' => 'outro@example.com'], []],
            'senha' => [['password' => 'senha-local-nova'], ['password' => 'senha-local-nova']],
            'subject' => [['google_sub' => 'outro-subject'], []],
            'senha removida' => [['password' => null], []],
        ];
    }

    #[DataProvider('mudancasDuranteDesafio')]
    public function test_credencial_modificada_invalida_prova_pendente(array $mudancas, array $tentativa): void
    {
        $cliente = $this->clienteLocal();
        $codigo = $this->desafio();
        $cliente->forceFill($mudancas)->save();
        $antes = $cliente->fresh()->getRawOriginal();
        $this->postJson('/api/auth/cliente/google/vincular', $this->dados($codigo, $tentativa))->assertUnprocessable();
        $this->assertSame($antes, $cliente->fresh()->getRawOriginal());
        $this->assertDatabaseCount('personal_access_tokens', 0);
    }

    public function test_legado_sem_senha_nao_usa_senha_dummy_nem_timestamp_ou_foto_como_prova(): void
    {
        $cliente = $this->clienteLocal();
        $cliente->update(['password' => null, 'foto_google_url' => 'https://lh3.googleusercontent.com/a/legado', 'email_verificado_em' => now()]);
        $antes = $cliente->fresh()->getRawOriginal();
        $this->postJson('/api/auth/cliente/google/vincular', $this->dados($this->desafio()))->assertUnprocessable();
        $this->assertSame($antes, $cliente->fresh()->getRawOriginal());
        $this->assertDatabaseCount('personal_access_tokens', 0);
    }

    public function test_nao_emite_desafio_para_email_duplicado_ou_subject_ja_vinculado(): void
    {
        $cliente = $this->clienteLocal();
        $this->garantirCliente('duplicado', ['email' => 'Local@Example.com', 'password' => 'senha-local-segura']);
        $this->assertSame('http://localhost:5173/login?erro=google_conflito_conta', $this->retornoGoogle());
        Cliente::whereKey('duplicado')->delete();
        $cliente->forceFill(['google_sub' => 'outro-subject'])->save();
        $this->assertSame('http://localhost:5173/login?erro=google_conflito_conta', $this->retornoGoogle());
        $this->assertDatabaseCount('personal_access_tokens', 0);
    }

    public function test_colisao_surgida_depois_do_desafio_nao_escolhe_ou_sobrescreve_conta(): void
    {
        $cliente = $this->clienteLocal();
        $codigo = $this->desafio();
        $outro = $this->garantirCliente('duplicado', ['email' => 'Local@Example.com']);
        $this->postJson('/api/auth/cliente/google/vincular', $this->dados($codigo))->assertUnprocessable();
        $this->assertNull($cliente->fresh()->google_sub);
        $outro->update(['email' => 'outro@example.com']);
        $outro->forceFill(['google_sub' => 'subject-confirmado'])->save();
        $this->postJson('/api/auth/cliente/google/vincular', $this->dados($codigo))->assertUnprocessable();
        $this->assertNull($cliente->fresh()->google_sub);
        $this->assertDatabaseCount('personal_access_tokens', 0);
    }

    public function test_prova_de_user_com_mesmo_email_e_senha_nao_vincula_cliente(): void
    {
        $cliente = $this->clienteLocal();
        User::factory()->create(['email' => $cliente->email, 'password' => 'senha-equipe']);
        $this->postJson('/api/auth/cliente/google/vincular', $this->dados($this->desafio(), ['password' => 'senha-equipe']))->assertUnprocessable();
        $this->assertNull($cliente->fresh()->google_sub);
        $this->assertDatabaseCount('personal_access_tokens', 0);
    }

    public static function caches(): array
    {
        return ['memoria' => ['array'], 'banco compartilhado' => ['database']];
    }

    #[DataProvider('caches')]
    public function test_falha_no_token_reverte_vinculo_mas_nao_reabilita_desafio_consumido(string $cache): void
    {
        Cache::setDefaultDriver($cache);
        $cliente = $this->clienteLocal();
        $codigo = $this->desafio();
        $antes = $cliente->fresh()->getRawOriginal();
        $evento = 'eloquent.creating: '.PersonalAccessToken::class;
        Event::listen($evento, fn () => throw new \RuntimeException('Falha local simulada.'));
        try {
            $this->postJson('/api/auth/cliente/google/vincular', $this->dados($codigo))->assertServerError();
        } finally {
            Event::forget($evento);
        }
        $this->assertSame($antes, $cliente->fresh()->getRawOriginal());
        $this->postJson('/api/auth/cliente/google/vincular', $this->dados($codigo))->assertUnprocessable();
        $this->assertDatabaseCount('personal_access_tokens', 0);
    }

    public function test_senha_errada_e_limitada_antes_de_permitir_abuso_do_desafio(): void
    {
        $cliente = $this->clienteLocal();
        $dados = $this->dados($this->desafio(), ['password' => 'senha-errada']);
        for ($tentativa = 0; $tentativa < 5; $tentativa++) {
            $this->postJson('/api/auth/cliente/google/vincular', $dados)->assertUnprocessable();
        }
        $this->postJson('/api/auth/cliente/google/vincular', $dados)->assertTooManyRequests();
        $this->assertNull($cliente->fresh()->google_sub);
        $this->assertDatabaseCount('personal_access_tokens', 0);
    }

    public function test_cache_so_guarda_chave_derivada_do_codigo_e_snapshot_sem_senha_em_claro(): void
    {
        $cliente = $this->clienteLocal();
        $codigo = $this->desafio();
        $chave = 'google-cliente-vinculo:'.hash_hmac('sha256', $codigo, config('app.key'));
        $snapshot = Cache::get($chave);
        $this->assertIsArray($snapshot);
        $this->assertSame($cliente->id, $snapshot['cliente_id']);
        $this->assertSame($this->tenant->id, $snapshot['tenant_id']);
        $this->assertStringNotContainsString($codigo, json_encode($snapshot));
        $this->assertStringNotContainsString($cliente->password, json_encode($snapshot));
        $this->assertStringNotContainsString('senha-local-segura', json_encode($snapshot));
        $this->assertNull(Cache::get('google-cliente-vinculo:'.$codigo));
    }

    public static function formatosInvalidos(): array
    {
        return ['codigo array' => [['codigo' => ['x']]], 'identificador array' => [['identificador' => ['x']]],
            'senha array' => [['password' => ['x']]], 'sem codigo' => [['codigo' => null]]];
    }

    #[DataProvider('formatosInvalidos')]
    public function test_valida_tipos_estruturais_sem_mutacao(array $alteracoes): void
    {
        $cliente = $this->clienteLocal();
        $this->postJson('/api/auth/cliente/google/vincular', $this->dados(str_repeat('x', 48), $alteracoes))->assertUnprocessable();
        $this->assertNull($cliente->fresh()->google_sub);
        $this->assertDatabaseCount('personal_access_tokens', 0);
    }

    public function test_endpoint_publico_aplica_limitador_login(): void
    {
        $rota = app('router')->getRoutes()->match(Request::create('/api/auth/cliente/google/vincular', 'POST'));
        $this->assertContains('throttle:login', $rota->gatherMiddleware());
        $this->assertNotContains('auth:sanctum', $rota->gatherMiddleware());
    }
}
