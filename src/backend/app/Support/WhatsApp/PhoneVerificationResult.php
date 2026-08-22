<?php

namespace App\Support\WhatsApp;

/**
 * Resultado da verificação de um código OTP. Em caso de sucesso carrega o token
 * de uso único (texto puro, entregue uma única vez ao cliente) que o cadastro
 * consome depois.
 */
class PhoneVerificationResult
{
    public function __construct(
        public readonly bool $ok,
        public readonly ?string $token = null,
    ) {}

    public static function ok(string $token): self
    {
        return new self(true, $token);
    }

    public static function fail(): self
    {
        return new self(false);
    }
}
