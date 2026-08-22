<?php

namespace App\Support\WhatsApp\Contracts;

use App\Support\WhatsApp\WhatsAppCredentials;
use App\Support\WhatsApp\WhatsAppResult;

/**
 * Contrato de provider de WhatsApp. Novos providers (Twilio, Zenvia) só
 * implementam esta interface — a regra de negócio não muda.
 */
interface WhatsAppProvider
{
    /**
     * @param  array<int, string>  $params  parâmetros do corpo do template
     */
    public function sendTemplate(WhatsAppCredentials $creds, string $to, string $template, array $params = []): WhatsAppResult;

    public function sendText(WhatsAppCredentials $creds, string $to, string $text): WhatsAppResult;
}
