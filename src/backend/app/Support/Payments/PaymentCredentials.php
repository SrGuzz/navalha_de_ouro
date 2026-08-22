<?php

namespace App\Support\Payments;

/**
 * Credenciais já resolvidas para falar com o provider. Objeto efêmero (só em
 * memória); a apiKey nunca é serializada nem logada.
 */
class PaymentCredentials
{
    public function __construct(
        public readonly string $provider,
        public readonly string $environment,
        public readonly string $baseUrl,
        public readonly string $apiKey,
        public readonly ?string $walletId = null,
    ) {}
}
