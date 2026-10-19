<?php

namespace Tests\Feature;

use Illuminate\Foundation\Testing\RefreshDatabase;
use Laravel\Sanctum\PersonalAccessToken;
use Tests\TestCase;

class GoogleClienteSessaoTest extends TestCase
{
    use RefreshDatabase;

    private function consultar(string $token, int $status): void
    {
        $this->app['auth']->forgetGuards();
        $this->withToken($token)->getJson('/api/auth/cliente/me')->assertStatus($status);
    }

    public function test_sessoes_google_legadas_sao_revogadas_sem_tocar_na_senha_ou_login_local(): void
    {
        $cliente = $this->garantirCliente('legado', ['email' => 'local@example.com', 'password' => 'senha-local-segura']);
        $hash = $cliente->password;
        $local = $cliente->createToken('cliente-spa')->plainTextToken;
        $googleA = $cliente->createToken('cliente-google')->plainTextToken;
        $googleB = $cliente->createToken('cliente-google')->plainTextToken;

        $this->consultar($googleA, 401);
        $this->assertNull(PersonalAccessToken::findToken($googleA));
        $this->assertNotNull(PersonalAccessToken::findToken($googleB));
        $this->consultar($googleB, 401);
        $this->assertNull(PersonalAccessToken::findToken($googleB));
        $this->consultar($local, 200);
        $this->assertSame($hash, $cliente->fresh()->password);
        $this->app['auth']->forgetGuards();
        $this->flushHeaders();
        $this->postJson('/api/auth/cliente/login', ['identificador' => 'local@example.com', 'password' => 'senha-local-segura'])
            ->assertOk()->assertJsonPath('cliente.id', $cliente->id);
    }

    public function test_token_legado_nao_pode_alterar_perfil_e_e_negado_mesmo_com_subject(): void
    {
        $cliente = $this->garantirCliente('vinculado', ['email' => 'original@example.com']);
        $cliente->forceFill(['google_sub' => 'subject-comprovado'])->save();
        // A imagem antiga ainda poderia emitir este nome durante uma troca de release.
        $legado = $cliente->createToken('cliente-google')->plainTextToken;
        $antes = $cliente->fresh()->getRawOriginal();

        $this->withToken($legado)->patchJson('/api/auth/cliente/me', [
            'nome' => 'Alteração indevida', 'email' => 'outro@example.com', 'password' => 'senha-invasora',
        ])->assertUnauthorized();

        $this->assertNull(PersonalAccessToken::findToken($legado));
        $this->assertSame($antes, $cliente->fresh()->getRawOriginal());
    }

    public function test_sessao_versionada_exige_vinculo_e_sessao_com_vinculo_continua_valida(): void
    {
        $cliente = $this->garantirCliente('novo');
        $semVinculo = $cliente->createToken('cliente-google-v2')->plainTextToken;
        $this->consultar($semVinculo, 401);
        $this->assertNull(PersonalAccessToken::findToken($semVinculo));

        $cliente->forceFill(['google_sub' => 'subject-novo'])->save();
        $comVinculo = $cliente->createToken('cliente-google-v2')->plainTextToken;
        $this->consultar($comVinculo, 200);
        $this->assertNotNull(PersonalAccessToken::findToken($comVinculo));
    }

    public function test_requisicao_em_outra_unidade_nao_revoga_token_e_equipe_nao_e_afetada(): void
    {
        $outra = $this->criarTenant('outra', 'outra');
        $this->comoTenant($outra);
        $cliente = $this->garantirCliente('cliente-outra');
        $token = $cliente->createToken('cliente-google')->plainTextToken;
        $this->comoTenant($this->tenant);
        $this->consultar($token, 401);
        $this->assertNotNull(PersonalAccessToken::findToken($token));

        $user = $this->atuarComoDono();
        $equipe = $user->createToken('spa-google')->plainTextToken;
        $this->app['auth']->forgetGuards();
        $this->withToken($equipe)->getJson('/api/auth/me')->assertOk();
        $this->assertNotNull(PersonalAccessToken::findToken($equipe));
    }
}
