<?php

namespace App\Mail;

use Illuminate\Bus\Queueable;
use Illuminate\Mail\Mailable;
use Illuminate\Mail\Mailables\Content;
use Illuminate\Mail\Mailables\Envelope;
use Illuminate\Queue\SerializesModels;

class TenantReadyMail extends Mailable
{
    use Queueable, SerializesModels;

    /** @param array{nome:string,barbearia:string,email:string,loginUrl:string} $dados */
    public function __construct(public array $dados) {}

    public function envelope(): Envelope
    {
        return new Envelope(subject: "Sua barbearia {$this->dados['barbearia']} está pronta");
    }

    public function content(): Content
    {
        return new Content(markdown: 'emails.tenant-ready', with: $this->dados);
    }
}
