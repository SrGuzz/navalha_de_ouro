<?php

namespace App\Mail;

use Illuminate\Bus\Queueable;
use Illuminate\Contracts\Queue\ShouldQueue;
use Illuminate\Mail\Mailable;
use Illuminate\Mail\Mailables\Content;
use Illuminate\Mail\Mailables\Envelope;
use Illuminate\Queue\SerializesModels;

/**
 * Convite de primeiro acesso ao painel — enviado quando um barbeiro é cadastrado
 * já com acesso ao sistema. O link (com token) leva à tela de definir senha,
 * montado pelo PasswordResetService via TenantUrlGenerator (subdomínio correto).
 */
class TeamInviteMail extends Mailable implements ShouldQueue
{
    use Queueable, SerializesModels;

    public function __construct(
        public string $nome,
        public string $barbearia,
        public string $conviteUrl,
        public int $validadeDias,
        // Dono da barbearia criada pela plataforma (texto de boas-vindas, não de equipe).
        public bool $dono = false,
    ) {
        // Pela fila e só depois do commit: falha do provedor de e-mail não
        // derruba a requisição (nem desfaz o cadastro); a fila tenta de novo.
        $this->afterCommit();
    }

    public function envelope(): Envelope
    {
        return new Envelope(
            subject: $this->dono ? 'Sua barbearia '.$this->barbearia.' está pronta' : 'Seu acesso à '.$this->barbearia,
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
                'dono' => $this->dono,
            ],
        );
    }
}
