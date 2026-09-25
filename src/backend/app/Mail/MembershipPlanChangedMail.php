<?php

namespace App\Mail;

use Illuminate\Bus\Queueable;
use Illuminate\Mail\Mailable;
use Illuminate\Mail\Mailables\Content;
use Illuminate\Mail\Mailables\Envelope;
use Illuminate\Queue\SerializesModels;

/**
 * Aviso de troca de plano: os benefícios do novo plano valem na hora, e o novo
 * valor entra na próxima cobrança (a cobrança já emitida no Asaas não muda).
 */
class MembershipPlanChangedMail extends Mailable
{
    use Queueable, SerializesModels;

    /** @param array<string, mixed> $dados */
    public function __construct(public array $dados) {}

    public function envelope(): Envelope
    {
        return new Envelope(
            subject: "Seu plano foi alterado para {$this->dados['plano']} — {$this->dados['barbearia']}",
        );
    }

    public function content(): Content
    {
        return new Content(markdown: 'emails.membership-plan-changed', with: $this->dados);
    }
}
