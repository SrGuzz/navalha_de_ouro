<?php

namespace App\Mail;

use Illuminate\Bus\Queueable;
use Illuminate\Mail\Mailable;
use Illuminate\Mail\Mailables\Content;
use Illuminate\Mail\Mailables\Envelope;
use Illuminate\Queue\SerializesModels;

class VagaListaEsperaMail extends Mailable
{
    use Queueable, SerializesModels;

    /** @param array{nome:string,barbearia:string,data:string,horarios:list<string>,servico:?string,url:string} $dados */
    public function __construct(public array $dados) {}

    public function envelope(): Envelope
    {
        return new Envelope(subject: "Abriu um horário na {$this->dados['barbearia']}");
    }

    public function content(): Content
    {
        return new Content(markdown: 'emails.vaga-lista-espera', with: $this->dados);
    }
}
