<?php

namespace App\Rules;

use Closure;
use Illuminate\Contracts\Validation\ValidationRule;

/**
 * Valida CPF ou CNPJ (dígitos verificadores) do responsável pela cobrança da
 * mensalidade — o Asaas só emite cobrança com documento válido.
 */
class CpfCnpj implements ValidationRule
{
    public function validate(string $attribute, mixed $value, Closure $fail): void
    {
        if (! self::isValid((string) $value)) {
            $fail('CPF ou CNPJ inválido.');
        }
    }

    public static function digits(string $value): string
    {
        return preg_replace('/\D/', '', $value) ?? '';
    }

    public static function isValid(string $value): bool
    {
        $doc = self::digits($value);

        return match (strlen($doc)) {
            11 => Cpf::isValid($doc),
            14 => self::cnpjValido($doc),
            default => false,
        };
    }

    /** Mascara para exibição: só os últimos dígitos ficam visíveis. */
    public static function mascarar(?string $value): ?string
    {
        $doc = self::digits((string) $value);
        if ($doc === '') {
            return null;
        }

        return strlen($doc) === 14
            ? '**.***.***/'.substr($doc, 8, 4).'-'.substr($doc, 12, 2)
            : '***.***.'.substr($doc, 6, 3).'-'.substr($doc, 9, 2);
    }

    private static function cnpjValido(string $cnpj): bool
    {
        if (preg_match('/^(\d)\1{13}$/', $cnpj)) {
            return false;
        }

        foreach ([12, 13] as $t) {
            $pesos = $t === 12 ? [5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2] : [6, 5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2];
            $soma = 0;
            for ($i = 0; $i < $t; $i++) {
                $soma += (int) $cnpj[$i] * $pesos[$i];
            }
            $resto = $soma % 11;
            $digito = $resto < 2 ? 0 : 11 - $resto;
            if ($digito !== (int) $cnpj[$t]) {
                return false;
            }
        }

        return true;
    }
}
