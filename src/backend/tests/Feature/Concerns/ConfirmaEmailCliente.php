<?php

namespace Tests\Feature\Concerns;

use App\Mail\EmailVerificationCodeMail;
use Illuminate\Support\Facades\Mail;

/** Confirma o e-mail pelos endpoints do cliente e devolve o token exigido no cadastro. */
trait ConfirmaEmailCliente
{
    protected function tokenEmailCliente(string $email): string
    {
        Mail::fake();
        // E-mail já cadastrado (ou inválido) nem recebe código: o cadastro falhará pelo próprio e-mail.
        if (! $this->postJson('/api/auth/cliente/email/send', ['email' => $email])->isOk()) {
            return 'sem-confirmacao';
        }

        $codigo = null;
        Mail::assertSent(EmailVerificationCodeMail::class, function (EmailVerificationCodeMail $mail) use (&$codigo, $email) {
            if ($mail->hasTo(mb_strtolower(trim($email)))) {
                $codigo = $mail->codigo;
            }

            return true;
        });

        return $this->postJson('/api/auth/cliente/email/verify', ['email' => $email, 'code' => $codigo])
            ->assertOk()->json('verificationToken');
    }
}
