<?php

namespace Tests\Feature;

use App\Mail\PasswordResetMail;
use App\Models\Cliente;
use App\Models\User;
use App\Support\Auth\PasswordResetService;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\Hash;
use Illuminate\Support\Facades\Mail;
use Illuminate\Validation\ValidationException;
use Tests\TestCase;

/**
 * "Esqueci a senha" por e-mail, para o cliente e para o painel (dono/equipe).
 * O link é escopado ao tenant; o token é de uso único e vale por tempo limitado.
 * A solicitação nunca revela se o e-mail existe.
 */
class PasswordResetTest extends TestCase
{
    use RefreshDatabase;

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
        User::factory()->create(['name' => 'Ricardo', 'email' => 'dono@ex.com', 'password' => Hash::make('senhaVelha1')]);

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
}
