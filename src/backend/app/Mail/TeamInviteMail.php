<?php

namespace App\Mail;

use Illuminate\Bus\Queueable;
use Illuminate\Mail\Mailable;
use Illuminate\Mail\Mailables\Content;
use Illuminate\Mail\Mailables\Envelope;
use Illuminate\Queue\SerializesModels;

/**
 * Convite de primeiro acesso ao painel — enviado quando um barbeiro é cadastrado
 * já com acesso ao sistema. O link (com token) leva à tela de definir senha,
 * montado pelo PasswordResetService via TenantUrlGenerator (subdomínio correto).
 */
class TeamInviteMail extends Mailable
{
    use Queueable, SerializesModels;

    public function __construct(
        public string $nome,
        public string $barbearia,
        public string $conviteUrl,
        public int $validadeDias,
    ) {}

    public function envelope(): Envelope
    {
        return new Envelope(
            subject: 'Seu acesso à '.$this->barbearia,
        );
    }

    public function content(): Content
    {
        return new Content(
            markdown: 'emails.team-invite',
            with: [
                'nome' => $this->nome,
                'barbearia' => $this->barbearia,
                'conviteUrl' => $this->conviteUrl,
                'validadeDias' => $this->validadeDias,
            ],
        );
    }
}
