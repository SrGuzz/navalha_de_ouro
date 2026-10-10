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

    /** Credenciais Asaas no ambiente configurado da plataforma (sandbox em HML). */
    public static function asaas(string $apiKey, ?string $walletId = null): self
    {
        $env = self::ambienteAsaas();
        $baseUrl = config('payments.asaas.base_url') ?: ($env === 'production'
            ? 'https://api.asaas.com/v3'
            : 'https://sandbox.asaas.com/api/v3');

        return new self('asaas', $env, $baseUrl, $apiKey, $walletId);
    }

    public static function ambienteAsaas(): string
    {
        return config('payments.asaas.environment', 'sandbox') === 'production' ? 'production' : 'sandbox';
    }
}
