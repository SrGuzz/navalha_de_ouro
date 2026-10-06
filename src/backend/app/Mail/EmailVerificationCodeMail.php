<?php

namespace App\Mail;

use Illuminate\Bus\Queueable;
use Illuminate\Mail\Mailable;
use Illuminate\Mail\Mailables\Content;
use Illuminate\Mail\Mailables\Envelope;
use Illuminate\Queue\SerializesModels;

/** Código de confirmação de e-mail (cadastro de barbearia ou de cliente). */
class EmailVerificationCodeMail extends Mailable
{
    use Queueable, SerializesModels;

    /**
     * @param  string  $motivo  Complemento de "Use o código abaixo para ...".
     * @param  string  $assinatura  Quem assina o e-mail (plataforma ou barbearia).
     */
    public function __construct(
        public string $codigo,
        public int $validadeMinutos,
        public string $motivo = 'continuar o cadastro da sua barbearia',
        public string $assinatura = 'Equipe AW Code',
    ) {}

    public function envelope(): Envelope
    {
        return new Envelope(subject: "Seu código de confirmação: {$this->codigo}");
    }

    public function content(): Content
    {
        return new Content(markdown: 'emails.email-verification-code', with: [
            'codigo' => $this->codigo,
            'validade' => $this->validadeMinutos,
            'motivo' => $this->motivo,
            'assinatura' => $this->assinatura,
        ]);
    }
}
