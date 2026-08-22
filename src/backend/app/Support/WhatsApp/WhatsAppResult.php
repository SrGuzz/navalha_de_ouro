<?php

namespace App\Support\WhatsApp;

/** Resultado de um envio, agnóstico de provider. */
final class WhatsAppResult
{
    public function __construct(
        public readonly bool $success,
        public readonly ?string $providerMessageId = null,
        public readonly ?string $errorCode = null,
        public readonly ?string $errorMessage = null,
    ) {}

    public static function ok(string $providerMessageId): self
    {
        return new self(true, $providerMessageId);
    }

    public static function fail(?string $code, ?string $message = null): self
    {
        return new self(false, null, $code, $message);
    }
}
