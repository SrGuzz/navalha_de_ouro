<?php

namespace App\Mail;

use Illuminate\Bus\Queueable;
use Illuminate\Mail\Mailable;
use Illuminate\Mail\Mailables\Content;
use Illuminate\Mail\Mailables\Envelope;
use Illuminate\Queue\SerializesModels;

/**
 * Boas-vindas ao cliente que acabou de contratar um plano de assinatura. Os
 * dados chegam prontos (formatados) do SendMembershipEmail.
 */
class MembershipWelcomeMail extends Mailable
{
    use Queueable, SerializesModels;

    /** @param array<string, mixed> $dados */
    public function __construct(public array $dados) {}

    public function envelope(): Envelope
    {
        return new Envelope(
            subject: "Bem-vindo ao {$this->dados['plano']} — {$this->dados['barbearia']}",
        );
    }

    public function content(): Content
    {
        return new Content(markdown: 'emails.membership-welcome', with: $this->dados);
    }
}
