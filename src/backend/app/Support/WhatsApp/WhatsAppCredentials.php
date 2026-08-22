<?php

namespace App\Support\WhatsApp;

/** Credenciais resolvidas pelo WhatsAppManager (nunca logadas/serializadas). */
final class WhatsAppCredentials
{
    public function __construct(
        public readonly string $provider,      // 'meta'
        public readonly string $accountType,   // 'platform' | 'tenant'
        public readonly string $phoneNumberId,
        public readonly string $accessToken,
        public readonly ?string $wabaId = null,
    ) {}
}
