<?php

namespace Tests\Feature;

use App\Mail\PasswordResetMail;
use App\Models\Cliente;
use App\Models\PasswordReset;
use App\Models\User;
use App\Support\Auth\PasswordResetService;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Hash;
use Illuminate\Support\Facades\Mail;
use Illuminate\Validation\ValidationException;
use Spatie\Permission\Models\Role;
use Tests\TestCase;

/**
 * "Esqueci a senha" por e-mail, para o cliente e para o painel (dono/equipe).
 * O link é escopado ao tenant; o token é de uso único e vale por tempo limitado.
 * A solicitação nunca revela se o e-mail existe.
 */
class PasswordResetTest extends TestCase
{
    use RefreshDatabase;

    /** Dono da barbearia (perfil de equipe: só assim entra no painel). */
    private function dono(array $attrs): User
    {
        Role::findOrCreate('dono', 'web');
        $user = User::factory()->create($attrs);
        $user->syncRoles(['dono']);

        return $user;
    }

    /** Extrai o token do link de redefinição de um PasswordResetMail capturado. */
    private function tokenDoEmail(PasswordResetMail $mail): string
    {
        parse_str((string) parse_url($mail->resetUrl, PHP_URL_QUERY), $q);

        return (string) ($q['token'] ?? '');
    }

    public function test_cliente_redefine_a_senha_pelo_link_do_email(): void
    {
        Mail::fake();
        Cliente::create([
            'id' => 'c1', 'tenant_id' => 'x', 'nome' => 'Thiago', 'email' => 'thiago@ex.com',
            'telefone' => '(11) 98888-0000', 'password' => 'senhaVelha1', 'cliente_desde' => '2024-01-01',
        ]);

        $this->postJson('/api/auth/cliente/password/forgot', ['email' => 'thiago@ex.com'])->assertOk();

        $capturado = null;
        Mail::assertQueued(PasswordResetMail::class, function (PasswordResetMail $mail) use (&$capturado) {
            $capturado = $mail;

            return $mail->hasTo('thiago@ex.com');
        });

        $this->postJson('/api/auth/cliente/password/reset', [
            'email' => 'thiago@ex.com',
            'token' => $this->tokenDoEmail($capturado),
            'password' => 'senhaNova123',
        ])->assertOk();

        // A senha nova entra; a antiga não.
        $this->postJson('/api/auth/cliente/login', ['identificador' => 'thiago@ex.com', 'password' => 'senhaNova123'])
            ->assertOk();
        $this->postJson('/api/auth/cliente/login', ['identificador' => 'thiago@ex.com', 'password' => 'senhaVelha1'])
            ->assertStatus(422);
    }

    public function test_dono_redefine_a_senha_pelo_link_do_email(): void
    {
        Mail::fake();
        $this->dono(['name' => 'Ricardo', 'email' => 'dono@ex.com', 'password' => Hash::make('senhaVelha1')]);

        $this->postJson('/api/auth/password/forgot', ['email' => 'dono@ex.com'])->assertOk();

        $capturado = null;
        Mail::assertQueued(PasswordResetMail::class, function (PasswordResetMail $mail) use (&$capturado) {
            $capturado = $mail;

            return $mail->hasTo('dono@ex.com');
        });

        $this->postJson('/api/auth/password/reset', [
            'email' => 'dono@ex.com',
            'token' => $this->tokenDoEmail($capturado),
            'password' => 'senhaNova123',
        ])->assertOk();

        $this->postJson('/api/auth/login', ['email' => 'dono@ex.com', 'password' => 'senhaNova123'])->assertOk();
        $this->postJson('/api/auth/login', ['email' => 'dono@ex.com', 'password' => 'senhaVelha1'])->assertStatus(422);
    }

    public function test_forgot_nao_revela_ausencia_da_conta_e_nao_envia(): void
    {
        Mail::fake();

        // E-mail sem conta: resposta é a mesma (200), mas nada é enviado.
        $this->postJson('/api/auth/cliente/password/forgot', ['email' => 'ninguem@ex.com'])->assertOk();

        Mail::assertNothingSent();
    }

    public function test_reset_falha_com_token_invalido(): void
    {
        Mail::fake();
        Cliente::create([
            'id' => 'c2', 'tenant_id' => 'x', 'nome' => 'Dan', 'email' => 'dan@ex.com',
            'telefone' => '(11) 97777-0000', 'password' => 'senhaVelha1', 'cliente_desde' => '2024-01-01',
        ]);
        $this->postJson('/api/auth/cliente/password/forgot', ['email' => 'dan@ex.com'])->assertOk();

        $this->postJson('/api/auth/cliente/password/reset', [
            'email' => 'dan@ex.com',
            'token' => 'token-errado',
            'password' => 'senhaNova123',
        ])->assertStatus(422);

        // Continua entrando com a senha antiga (nada mudou).
        $this->postJson('/api/auth/cliente/login', ['identificador' => 'dan@ex.com', 'password' => 'senhaVelha1'])
            ->assertOk();
    }

    public function test_token_e_de_uso_unico(): void
    {
        Mail::fake();
        Cliente::create([
            'id' => 'c3', 'tenant_id' => 'x', 'nome' => 'Léo', 'email' => 'leo@ex.com',
            'telefone' => '(11) 96666-0000', 'password' => 'senhaVelha1', 'cliente_desde' => '2024-01-01',
        ]);
        $this->postJson('/api/auth/cliente/password/forgot', ['email' => 'leo@ex.com'])->assertOk();

        $capturado = null;
        Mail::assertQueued(PasswordResetMail::class, function (PasswordResetMail $mail) use (&$capturado) {
            $capturado = $mail;

            return true;
        });
        $token = $this->tokenDoEmail($capturado);

        $this->postJson('/api/auth/cliente/password/reset', ['email' => 'leo@ex.com', 'token' => $token, 'password' => 'senhaNova123'])
            ->assertOk();
        // Segundo uso do mesmo token é rejeitado.
        $this->postJson('/api/auth/cliente/password/reset', ['email' => 'leo@ex.com', 'token' => $token, 'password' => 'outraSenha123'])
            ->assertStatus(422);
    }

    public function test_token_de_um_tenant_nao_vale_em_outro(): void
    {
        Mail::fake();
        $service = app(PasswordResetService::class);

        // Conta com o MESMO e-mail em dois tenants (e-mail é único por unidade).
        Cliente::create([
            'id' => 'ca', 'tenant_id' => 'x', 'nome' => 'A', 'email' => 'mesmo@ex.com',
            'telefone' => '(11) 95555-0000', 'password' => 'senhaVelha1', 'cliente_desde' => '2024-01-01',
        ]);
        $tenantB = $this->criarTenant('tenant-b', 'outrabarbearia');
        $this->comoTenant($tenantB);
        Cliente::create([
            'id' => 'cb', 'tenant_id' => 'x', 'nome' => 'B', 'email' => 'mesmo@ex.com',
            'telefone' => '(11) 94444-0000', 'password' => 'senhaVelhaB1', 'cliente_desde' => '2024-01-01',
        ]);

        // Gera o token no tenant A.
        $service->request($this->tenant, PasswordResetService::GUARD_CLIENTE, 'mesmo@ex.com');
        $capturado = null;
        Mail::assertQueued(PasswordResetMail::class, function (PasswordResetMail $mail) use (&$capturado) {
            $capturado = $mail;

            return true;
        });
        $tokenA = $this->tokenDoEmail($capturado);

        // O token de A NÃO redefine a conta de B (escopo por tenant).
        $this->expectException(ValidationException::class);
        $service->reset($tenantB, PasswordResetService::GUARD_CLIENTE, 'mesmo@ex.com', $tokenA, 'invasao123');
    }

    /** Pede o link pelo endpoint e devolve o token do último e-mail enviado. */
    private function pedirLink(string $rota, string $email): string
    {
        $this->postJson($rota, ['email' => $email])->assertOk();
        $capturado = null;
        Mail::assertQueued(PasswordResetMail::class, function (PasswordResetMail $mail) use (&$capturado) {
            $capturado = $mail;

            return true;
        });

        return $this->tokenDoEmail($capturado);
    }

    public function test_dono_redefine_e_as_sessoes_caem_com_o_id_em_texto(): void
    {
        // No PostgreSQL com prepares emulados, comparar tokenable_id (texto) com o
        // id inteiro do User dava erro 500 depois de trocar a senha e gastar o link.
        Mail::fake();
        $dono = $this->dono(['email' => 'dono@ex.com', 'password' => Hash::make('senhaVelha1')]);
        $dono->createToken('painel');
        $token = $this->pedirLink('/api/auth/password/forgot', 'dono@ex.com');

        $bindings = [];
        DB::listen(function ($query) use (&$bindings) {
            if (str_starts_with($query->sql, 'delete from "personal_access_tokens"')) {
                $bindings = $query->bindings;
            }
        });
        $this->postJson('/api/auth/password/reset', ['email' => 'dono@ex.com', 'token' => $token, 'password' => 'senhaNova123'])
            ->assertOk();

        $this->assertNotEmpty($bindings);
        $this->assertContainsOnly('string', $bindings);
        $this->assertSame(0, $dono->tokens()->count());
    }

    public function test_falha_no_meio_nao_troca_a_senha_nem_gasta_o_link(): void
    {
        Mail::fake();
        $this->dono(['email' => 'dono@ex.com', 'password' => Hash::make('senhaVelha1')]);
        $token = $this->pedirLink('/api/auth/password/forgot', 'dono@ex.com');

        $falhar = true;
        PasswordReset::updated(function () use (&$falhar) {
            if ($falhar) {
                $falhar = false;
                throw new \RuntimeException('queda no meio');
            }
        });

        $this->postJson('/api/auth/password/reset', ['email' => 'dono@ex.com', 'token' => $token, 'password' => 'senhaNova123'])
            ->assertStatus(500);
        // Nada mudou: a senha antiga vale e o mesmo link funciona na segunda tentativa.
        $this->postJson('/api/auth/login', ['email' => 'dono@ex.com', 'password' => 'senhaVelha1'])->assertOk();
        $this->postJson('/api/auth/password/reset', ['email' => 'dono@ex.com', 'token' => $token, 'password' => 'senhaNova123'])
            ->assertOk();
        $this->postJson('/api/auth/login', ['email' => 'dono@ex.com', 'password' => 'senhaNova123'])->assertOk();
    }

    public function test_repetir_o_envio_com_o_mesmo_link_e_a_mesma_senha_responde_sucesso(): void
    {
        Mail::fake();
        Cliente::create([
            'id' => 'c9', 'tenant_id' => 'x', 'nome' => 'Rui', 'email' => 'rui@ex.com',
            'telefone' => '(11) 93333-0000', 'password' => 'senhaVelha1', 'cliente_desde' => '2024-01-01',
        ]);
        $token = $this->pedirLink('/api/auth/cliente/password/forgot', 'rui@ex.com');
        $dados = ['email' => 'rui@ex.com', 'token' => $token, 'password' => 'senhaNova123'];

        $this->postJson('/api/auth/cliente/password/reset', $dados)->assertOk();
        // Clique duplo / resposta perdida: a troca já está feita, então não é erro.
        $this->postJson('/api/auth/cliente/password/reset', $dados)->assertOk();

        // Passado o prazo curto, o link usado volta a ser só "inválido".
        $this->travel(16)->minutes();
        $this->postJson('/api/auth/cliente/password/reset', $dados)->assertStatus(422);
    }

    public function test_pedir_de_novo_antes_do_intervalo_nao_manda_outro_link(): void
    {
        Mail::fake();
        $this->dono(['email' => 'dono@ex.com', 'password' => Hash::make('senhaVelha1')]);

        $primeiro = $this->postJson('/api/auth/password/forgot', ['email' => 'dono@ex.com'])->assertOk();
        $this->assertFalse($primeiro->json('jaEnviado'));
        $this->assertSame(120, $primeiro->json('reenviarEm'));

        $segundo = $this->postJson('/api/auth/password/forgot', ['email' => 'DONO@ex.com '])->assertOk();
        $this->assertTrue($segundo->json('jaEnviado'));
        $this->assertGreaterThan(0, $segundo->json('reenviarEm'));
        $this->assertStringContainsString('continua valendo', $segundo->json('message'));
        Mail::assertQueued(PasswordResetMail::class, 1);

        // E-mail sem conta: mesma resposta, para não revelar quem tem cadastro.
        $this->postJson('/api/auth/password/forgot', ['email' => 'ninguem@ex.com'])->assertOk()->assertJsonPath('jaEnviado', false);
        $this->postJson('/api/auth/password/forgot', ['email' => 'ninguem@ex.com'])->assertOk()->assertJsonPath('jaEnviado', true);
        Mail::assertQueued(PasswordResetMail::class, 1);
    }

    public function test_depois_do_intervalo_reenvia_e_o_link_anterior_continua_valendo(): void
    {
        Mail::fake();
        $this->dono(['email' => 'dono@ex.com', 'password' => Hash::make('senhaVelha1')]);

        $tokens = [];
        $this->postJson('/api/auth/password/forgot', ['email' => 'dono@ex.com'])->assertOk();
        $this->travel(121)->seconds();
        $this->postJson('/api/auth/password/forgot', ['email' => 'dono@ex.com'])->assertOk()->assertJsonPath('jaEnviado', false);
        Mail::assertQueued(PasswordResetMail::class, function (PasswordResetMail $mail) use (&$tokens) {
            $tokens[] = $this->tokenDoEmail($mail);

            return true;
        });
        $this->assertCount(2, $tokens);

        // O e-mail que chegou primeiro ainda funciona; usado ele, o outro deixa de valer.
        $this->postJson('/api/auth/password/reset', ['email' => 'dono@ex.com', 'token' => $tokens[0], 'password' => 'senhaNova123'])
            ->assertOk();
        $this->postJson('/api/auth/password/reset', ['email' => 'dono@ex.com', 'token' => $tokens[1], 'password' => 'outraSenha123'])
            ->assertStatus(422);
    }
}
