<?php

namespace App\Mail;

use Illuminate\Bus\Queueable;
use Illuminate\Contracts\Queue\ShouldQueue;
use Illuminate\Mail\Mailable;
use Illuminate\Mail\Mailables\Content;
use Illuminate\Mail\Mailables\Envelope;
use Illuminate\Queue\SerializesModels;

class LembreteAcessoMail extends Mailable implements ShouldQueue
{
    use Queueable, SerializesModels;

    /** @param list<array{nome:string,loginUrl:string}> $barbearias */
    public function __construct(public array $barbearias)
    {
        // Pela fila e só depois do commit: falha do provedor de e-mail não
        // derruba a requisição (nem desfaz o cadastro); a fila tenta de novo.
        $this->afterCommit();
    }

    public function envelope(): Envelope
    {
        return new Envelope(subject: 'Seu acesso ao painel da barbearia');
    }

    public function content(): Content
    {
        return new Content(markdown: 'emails.lembrete-acesso', with: ['barbearias' => $this->barbearias]);
    }
}
