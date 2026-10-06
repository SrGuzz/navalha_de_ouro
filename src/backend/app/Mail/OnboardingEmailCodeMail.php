<?php

namespace App\Mail;

use Illuminate\Bus\Queueable;
use Illuminate\Mail\Mailable;
use Illuminate\Mail\Mailables\Content;
use Illuminate\Mail\Mailables\Envelope;
use Illuminate\Queue\SerializesModels;

/** Código de confirmação do e-mail no cadastro de uma nova barbearia. */
class OnboardingEmailCodeMail extends Mailable
{
    use Queueable, SerializesModels;

    public function __construct(public string $codigo, public int $validadeMinutos) {}

    public function envelope(): Envelope
    {
        return new Envelope(subject: "Seu código de confirmação: {$this->codigo}");
    }

    public function content(): Content
    {
        return new Content(markdown: 'emails.onboarding-email-code', with: [
            'codigo' => $this->codigo,
            'validade' => $this->validadeMinutos,
        ]);
    }
}
