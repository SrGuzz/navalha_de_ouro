<?php

namespace App\Support\WhatsApp;

/**
 * Diferencia falha TRANSITÓRIA (rede, indisponibilidade, rate limit → pode
 * retentar) de DEFINITIVA (template inválido, credencial errada, sem telefone →
 * retry não adianta). Conservador: o que não for claramente transitório é
 * tratado como definitivo, evitando retentativas inúteis.
 */
class WhatsAppErrorClassifier
{
    /** Códigos da Meta / rede considerados transitórios. */
    private const RETRYABLE = [
        'http_exception', // exceção de rede/timeout no cliente HTTP
        '429',            // too many requests (HTTP)
        '130429',         // rate limit hit
        '131056',         // (pair) rate limit
        '133016',         // temporarily blocked for restrictions
        '80007',          // rate limit issues
        '131048',         // spam rate limit
        '368',            // temporarily blocked
    ];

    public static function isRetryable(?string $errorCode): bool
    {
        if ($errorCode === null || $errorCode === '') {
            return false;
        }

        if (in_array($errorCode, self::RETRYABLE, true)) {
            return true;
        }

        // Qualquer 5xx de HTTP é transitório.
        return (bool) preg_match('/^5\d\d$/', $errorCode);
    }
}
