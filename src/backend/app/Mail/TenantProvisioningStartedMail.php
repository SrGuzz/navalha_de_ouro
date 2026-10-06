<?php

namespace App\Mail;

use Illuminate\Bus\Queueable;
use Illuminate\Mail\Mailable;
use Illuminate\Mail\Mailables\Content;
use Illuminate\Mail\Mailables\Envelope;
use Illuminate\Queue\SerializesModels;

/** Enviado logo após o cadastro: link para acompanhar a ativação do domínio. */
class TenantProvisioningStartedMail extends Mailable
{
    use Queueable, SerializesModels;

    /** @param array{nome:string,barbearia:string,dominio:string,acompanhamentoUrl:string} $dados */
    public function __construct(public array $dados) {}

    public function envelope(): Envelope
    {
        return new Envelope(subject: "Estamos preparando a {$this->dados['barbearia']}");
    }

    public function content(): Content
    {
        return new Content(markdown: 'emails.tenant-provisioning-started', with: $this->dados);
    }
}
