<?php

namespace App\Rules;

use Closure;
use Illuminate\Contracts\Validation\ValidationRule;

/**
 * Valida CPF (formato + dígitos verificadores). O Asaas exige CPF/CNPJ válido do
 * cliente para gerar cobrança PIX — validar aqui evita mandar lixo ao provider.
 * Aceita com ou sem máscara; a normalização (só dígitos) fica em digits().
 */
class Cpf implements ValidationRule
{
    public function validate(string $attribute, mixed $value, Closure $fail): void
    {
        if (! self::isValid((string) $value)) {
            $fail('CPF inválido.');
        }
    }

    /** Só os 11 dígitos do CPF (remove máscara). */
    public static function digits(string $value): string
    {
        return preg_replace('/\D/', '', $value) ?? '';
    }

    public static function isValid(string $value): bool
    {
        $cpf = self::digits($value);

        // 11 dígitos e não pode ser todos iguais (000..., 111... são inválidos).
        if (strlen($cpf) !== 11 || preg_match('/^(\d)\1{10}$/', $cpf)) {
            return false;
        }

        // Dígitos verificadores.
        for ($t = 9; $t < 11; $t++) {
            $soma = 0;
            for ($i = 0; $i < $t; $i++) {
                $soma += (int) $cpf[$i] * (($t + 1) - $i);
            }
            $resto = ($soma * 10) % 11;
            $digito = $resto === 10 ? 0 : $resto;
            if ($digito !== (int) $cpf[$t]) {
                return false;
            }
        }

        return true;
    }
}
