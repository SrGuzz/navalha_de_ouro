<?php

namespace App\Mail;

use Illuminate\Bus\Queueable;
use Illuminate\Contracts\Queue\ShouldQueue;
use Illuminate\Mail\Mailable;
use Illuminate\Mail\Mailables\Content;
use Illuminate\Mail\Mailables\Envelope;
use Illuminate\Queue\SerializesModels;

/**
 * E-mail de "esqueci a senha" — serve tanto para o cliente quanto para o painel
 * (só muda a saudação/URL). O link já vem pronto (com token e e-mail), montado
 * pelo PasswordResetService via TenantUrlGenerator (subdomínio correto).
 */
class PasswordResetMail extends Mailable implements ShouldQueue
{
    use Queueable, SerializesModels;

    public function __construct(
        public string $nome,
        public string $barbearia,
        public string $resetUrl,
        public int $minutos,
    ) {
        // Pela fila e só depois do commit: falha do provedor de e-mail não
        // derruba a requisição (nem desfaz o cadastro); a fila tenta de novo.
        $this->afterCommit();
    }

    public function envelope(): Envelope
    {
        return new Envelope(
            subject: 'Redefinição de senha — '.$this->barbearia,
        );
    }

    public function content(): Content
    {
        return new Content(
            markdown: 'emails.password-reset',
            with: [
                'nome' => $this->nome,
                'barbearia' => $this->barbearia,
                'resetUrl' => $this->resetUrl,
                'minutos' => $this->minutos,
            ],
        );
    }
}
