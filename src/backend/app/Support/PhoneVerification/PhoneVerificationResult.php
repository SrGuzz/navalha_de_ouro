<?php

namespace App\Support\PhoneVerification;

/**
 * Resultado da confirmação de um telefone, independente do provider. Em caso de
 * sucesso carrega o token de uso único (texto puro, entregue uma única vez) que
 * o cadastro consome depois — o resto do sistema nunca sabe qual provider
 * (WhatsApp OTP ou Firebase) fez a verificação.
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
