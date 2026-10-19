<?php

namespace App\Support\Payments;

/**
 * Resultado de uma operação no provider. Em sucesso traz o id do provider, o
 * status cru e (para PIX) o copia-e-cola + imagem do QR. Em falha traz código e
 * mensagem — nunca segredos.
 */
class PaymentResult
{
    /**
     * @param  array<string, mixed>  $extra
     */
    public function __construct(
        public readonly bool $success,
        public readonly ?string $providerPaymentId = null,
        public readonly ?string $providerStatus = null,
        public readonly ?string $pixPayload = null,
        public readonly ?string $pixEncodedImage = null,
        public readonly ?string $expiresAt = null,
        public readonly ?string $errorCode = null,
        public readonly ?string $errorMessage = null,
        public readonly array $refunds = [],
        public readonly ?int $httpStatus = null,
    ) {}

    public static function ok(
        string $providerPaymentId,
        ?string $providerStatus = null,
        ?string $pixPayload = null,
        ?string $pixEncodedImage = null,
        ?string $expiresAt = null,
        array $refunds = [],
    ): self {
        return new self(true, $providerPaymentId, $providerStatus, $pixPayload, $pixEncodedImage, $expiresAt, refunds: $refunds);
    }

    public static function fail(
        string $errorCode,
        ?string $errorMessage = null,
        ?string $providerPaymentId = null,
        ?string $providerStatus = null,
        ?int $httpStatus = null,
    ): self {
        return new self(
            false,
            providerPaymentId: $providerPaymentId,
            providerStatus: $providerStatus,
            errorCode: $errorCode,
            errorMessage: $errorMessage,
            httpStatus: $httpStatus,
        );
    }
}
