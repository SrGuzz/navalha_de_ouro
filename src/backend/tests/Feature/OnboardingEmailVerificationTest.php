<?php

namespace Tests\Feature;

use App\Mail\EmailVerificationCodeMail;
use App\Support\Onboarding\EmailVerification;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Routing\Middleware\ThrottleRequests;
use Illuminate\Support\Facades\Mail;
use Tests\TestCase;

/** Confirmação do e-mail do dono no cadastro público (código + regras RFC/DNS). */
class OnboardingEmailVerificationTest extends TestCase
{
    use RefreshDatabase;

    protected function setUp(): void
    {
        parent::setUp();
        $this->withoutMiddleware(ThrottleRequests::class);
        Mail::fake();
    }

    private function codigoEnviado(string $email): string
    {
        $codigo = null;
        Mail::assertSent(EmailVerificationCodeMail::class, function (EmailVerificationCodeMail $mail) use (&$codigo, $email) {
            if ($mail->hasTo($email)) {
                $codigo = $mail->codigo;
            }

            return true;
        });

        return (string) $codigo;
    }

    public function test_envia_codigo_e_confirma_o_email(): void
    {
        $this->postJson('/api/onboarding/email/send', ['email' => 'Dona@Nova.com'])
            ->assertOk()
            ->assertJsonPath('resendAfter', EmailVerification::ESPERA_REENVIO);

        $codigo = $this->codigoEnviado('dona@nova.com'); // enviado ao endereço normalizado
        $this->assertMatchesRegularExpression('/^\d{6}$/', $codigo);

        $token = $this->postJson('/api/onboarding/email/verify', ['email' => 'dona@nova.com', 'code' => $codigo])
            ->assertOk()
            ->assertJsonPath('verified', true)
            ->json('verificationToken');

        $verificacao = app(EmailVerification::class);
        $this->assertTrue($verificacao->confere('DONA@nova.com', $token));
        $this->assertFalse($verificacao->confere('outra@nova.com', $token));

        // O código é de uso único.
        $this->postJson('/api/onboarding/email/verify', ['email' => 'dona@nova.com', 'code' => $codigo])
            ->assertStatus(422)
            ->assertJsonPath('errors.code.0', 'O código expirou. Peça um novo código.');
    }

    public function test_reenvio_respeita_a_espera(): void
    {
        $this->postJson('/api/onboarding/email/send', ['email' => 'dona@nova.com'])->assertOk();

        $this->postJson('/api/onboarding/email/send', ['email' => 'dona@nova.com'])
            ->assertStatus(429)
            ->assertJsonPath('retryAfter', 60);

        $this->travel(61)->seconds();
        $this->postJson('/api/onboarding/email/send', ['email' => 'dona@nova.com'])->assertOk();
        Mail::assertSent(EmailVerificationCodeMail::class, 2);
    }

    public function test_limita_envios_por_hora_para_o_mesmo_email(): void
    {
        for ($i = 0; $i < EmailVerification::MAX_ENVIOS_POR_HORA; $i++) {
            $this->postJson('/api/onboarding/email/send', ['email' => 'alvo@nova.com'])->assertOk();
            $this->travel(61)->seconds();
        }

        $this->postJson('/api/onboarding/email/send', ['email' => 'alvo@nova.com'])->assertStatus(429);
        Mail::assertSent(EmailVerificationCodeMail::class, EmailVerification::MAX_ENVIOS_POR_HORA);
    }

    public function test_codigo_errado_e_limite_de_tentativas(): void
    {
        $this->postJson('/api/onboarding/email/send', ['email' => 'dona@nova.com'])->assertOk();
        $certo = $this->codigoEnviado('dona@nova.com');
        $errado = $certo === '000000' ? '111111' : '000000';

        $this->postJson('/api/onboarding/email/verify', ['email' => 'dona@nova.com', 'code' => $errado])
            ->assertStatus(422)
            ->assertJsonPath('errors.code.0', 'Código incorreto. Confira e digite novamente.');

        for ($i = 1; $i < EmailVerification::MAX_TENTATIVAS; $i++) {
            $this->postJson('/api/onboarding/email/verify', ['email' => 'dona@nova.com', 'code' => $errado])->assertStatus(422);
        }

        // Esgotou as tentativas: nem o código certo vale mais.
        $this->postJson('/api/onboarding/email/verify', ['email' => 'dona@nova.com', 'code' => $certo])
            ->assertStatus(422)
            ->assertJsonPath('errors.code.0', 'Muitas tentativas erradas. Peça um novo código.');
    }

    public function test_codigo_expira(): void
    {
        $this->postJson('/api/onboarding/email/send', ['email' => 'dona@nova.com'])->assertOk();
        $codigo = $this->codigoEnviado('dona@nova.com');

        $this->travel(EmailVerification::VALIDADE_CODIGO + 1)->seconds();

        $this->postJson('/api/onboarding/email/verify', ['email' => 'dona@nova.com', 'code' => $codigo])
            ->assertStatus(422)
            ->assertJsonPath('errors.code.0', 'O código expirou. Peça um novo código.');
    }

    public function test_falha_do_provedor_de_email_nao_registra_codigo(): void
    {
        Mail::shouldReceive('to')->andThrow(new \RuntimeException('smtp fora'));

        $this->postJson('/api/onboarding/email/send', ['email' => 'dona@nova.com'])
            ->assertStatus(503)
            ->assertJsonPath('message', 'Não foi possível enviar o e-mail agora. Tente novamente em instantes.');

        $this->postJson('/api/onboarding/email/verify', ['email' => 'dona@nova.com', 'code' => '123456'])
            ->assertJsonPath('errors.code.0', 'O código expirou. Peça um novo código.');
    }

    public function test_checagem_rejeita_formato_invalido(): void
    {
        foreach (['dona', 'dona@@nova.com', 'dona@', 'do na@nova.com'] as $email) {
            $this->postJson('/api/onboarding/email/check', ['email' => $email])
                ->assertStatus(422)
                ->assertJsonPath('errors.email.0', 'Formato de e-mail inválido. Confira se digitou certo.');
        }

        $this->postJson('/api/onboarding/email/check', ['email' => 'dona@nova.com'])
            ->assertOk()
            ->assertJsonPath('valid', true);
        Mail::assertNothingSent();
    }

    public function test_checagem_dns_rejeita_dominio_que_nao_recebe_email(): void
    {
        config()->set('onboarding.email_dns_check', true);

        // .invalid é reservado (RFC 2606) e nunca tem registro DNS.
        $this->postJson('/api/onboarding/email/check', ['email' => 'dona@barbearia.invalid'])
            ->assertStatus(422)
            ->assertJsonPath('errors.email.0', 'O domínio deste e-mail não recebe mensagens. Confira se digitou certo.');

        $this->postJson('/api/onboarding/email/send', ['email' => 'dona@barbearia.invalid'])->assertStatus(422);
        Mail::assertNothingSent();
    }
}
