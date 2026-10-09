<?php

namespace App\Mail;

use Illuminate\Bus\Queueable;
use Illuminate\Mail\Mailable;
use Illuminate\Mail\Mailables\Content;
use Illuminate\Mail\Mailables\Envelope;
use Illuminate\Queue\SerializesModels;

class LembreteAcessoMail extends Mailable
{
    use Queueable, SerializesModels;

    /** @param list<array{nome:string,loginUrl:string}> $barbearias */
    public function __construct(public array $barbearias) {}

    public function envelope(): Envelope
    {
        return new Envelope(subject: 'Seu acesso ao painel da barbearia');
    }

    public function content(): Content
    {
        return new Content(markdown: 'emails.lembrete-acesso', with: ['barbearias' => $this->barbearias]);
    }
}
