<?php

namespace Tests\Feature;

use App\Mail\EmailVerificationCodeMail;
use App\Models\Cliente;
use App\Support\CurrentTenant;
use App\Support\PhoneVerification\PhoneVerificationProvider;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Routing\Middleware\ThrottleRequests;
use Illuminate\Support\Facades\Mail;
use Tests\Feature\Concerns\ConfirmaEmailCliente;
use Tests\TestCase;

/** Confirmação do e-mail no auto-cadastro do cliente de uma barbearia. */
class ClienteEmailVerificationTest extends TestCase
{
    use ConfirmaEmailCliente;
    use RefreshDatabase;

    protected function setUp(): void
    {
        parent::setUp();
        $this->withoutMiddleware(ThrottleRequests::class);
        $this->mock(PhoneVerificationProvider::class)
            ->shouldReceive('consumir')
            ->andReturnUsing(fn ($tenant, $phone, $token) => $token === 'telefone-ok');
    }

    private function cadastro(array $o = []): array
    {
        return array_merge([
            'nome' => 'Cliente Novo',
            'email' => 'cliente@novo.com',
            'telefone' => '(11) 90000-1234',
            'cpf' => '111.444.777-35',
            'password' => 'segredo123',
            'verificationToken' => 'telefone-ok',
        ], $o);
    }

    public function test_codigo_assinado_pela_barbearia_e_cadastro_confirmado(): void
    {
        $token = $this->tokenEmailCliente('Cliente@Novo.com');
        Mail::assertSent(EmailVerificationCodeMail::class, function (EmailVerificationCodeMail $mail) {
            return $mail->hasTo('cliente@novo.com')
                && $mail->assinatura === $this->tenant->nome
                && str_contains($mail->motivo, $this->tenant->nome);
        });
        $this->postJson('/api/auth/cliente/registrar', $this->cadastro(['emailVerificationToken' => $token]))->assertCreated();

        $cliente = Cliente::withoutGlobalScopes()->where('email', 'cliente@novo.com')->firstOrFail();
        $this->assertNotNull($cliente->email_verificado_em);
        $this->assertNotNull($cliente->telefone_verificado_em);

        // Uso único.
        $this->postJson('/api/auth/cliente/registrar', $this->cadastro([
            'emailVerificationToken' => $token, 'telefone' => '(11) 90000-9999',
        ]))->assertStatus(422);
    }

    public function test_cadastro_sem_email_confirmado_e_recusado(): void
    {
        $this->postJson('/api/auth/cliente/registrar', $this->cadastro())
            ->assertStatus(422)
            ->assertJsonPath('errors.emailVerificationToken.0', 'Confirme seu e-mail antes de criar a conta.');

        $outro = $this->tokenEmailCliente('outro@novo.com');
        $this->postJson('/api/auth/cliente/registrar', $this->cadastro(['emailVerificationToken' => $outro]))
            ->assertStatus(422)
            ->assertJsonValidationErrorFor('emailVerificationToken');
        $this->assertSame(0, Cliente::withoutGlobalScopes()->count());
    }

    public function test_checagem_avisa_email_ja_cadastrado_na_barbearia(): void
    {
        Cliente::create([
            'id' => 'c1', 'tenant_id' => $this->tenant->id, 'nome' => 'Já Existe',
            'telefone' => '(11) 98712-4432', 'email' => 'ja@existe.com', 'password' => 'senha1234',
            'cliente_desde' => '2026-01-01', 'visitas' => 0, 'faltas' => 0, 'fidelidade_selos' => 0, 'creditos' => 0,
        ]);
        Mail::fake();

        $this->postJson('/api/auth/cliente/email/check', ['email' => 'JA@existe.com'])
            ->assertStatus(422)
            ->assertJsonPath('errors.email.0', 'Já existe uma conta com este e-mail. Entre ou recupere sua senha.');
        $this->postJson('/api/auth/cliente/email/send', ['email' => 'ja@existe.com'])->assertStatus(422);
        Mail::assertNothingSent();

        $this->postJson('/api/auth/cliente/email/check', ['email' => 'livre@existe.com'])->assertOk()->assertJsonPath('valid', true);
    }

    public function test_checagem_rfc_e_dns(): void
    {
        $this->postJson('/api/auth/cliente/email/check', ['email' => 'sem-arroba'])
            ->assertStatus(422)
            ->assertJsonPath('errors.email.0', 'Formato de e-mail inválido. Confira se digitou certo.');

        config()->set('onboarding.email_dns_check', true);
        $this->postJson('/api/auth/cliente/email/check', ['email' => 'cliente@barbearia.invalid'])
            ->assertStatus(422)
            ->assertJsonPath('errors.email.0', 'O domínio deste e-mail não recebe mensagens. Confira se digitou certo.');
    }

    public function test_confirmacao_de_uma_barbearia_nao_vale_em_outra(): void
    {
        $token = $this->tokenEmailCliente('cliente@novo.com');

        $outra = $this->criarTenant('outra', 'outra');
        app(CurrentTenant::class)->set($outra);

        $this->postJson('http://outra.'.config('tenant.domain').'/api/auth/cliente/registrar', $this->cadastro(['emailVerificationToken' => $token]))
            ->assertStatus(422)
            ->assertJsonValidationErrorFor('emailVerificationToken');
    }

    public function test_trocar_o_email_no_perfil_desfaz_a_confirmacao(): void
    {
        $token = $this->tokenEmailCliente('cliente@novo.com');
        $resposta = $this->postJson('/api/auth/cliente/registrar', $this->cadastro(['emailVerificationToken' => $token]))->assertCreated();

        $this->withToken($resposta->json('token'))->patchJson('/api/auth/cliente/me', [
            'nome' => 'Cliente Novo', 'email' => 'novo@email.com', 'telefone' => '(11) 90000-1234',
        ])->assertOk();

        $this->assertNull(Cliente::withoutGlobalScopes()->where('email', 'novo@email.com')->firstOrFail()->email_verificado_em);
    }
}
