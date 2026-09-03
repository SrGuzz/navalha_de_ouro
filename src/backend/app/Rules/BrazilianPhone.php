<?php

namespace App\Rules;

use App\Support\WhatsApp\PhoneNumber;
use Closure;
use Illuminate\Contracts\Validation\ValidationRule;

/** Valida telefone brasileiro com DDD real e tamanho compatível com móvel/fixo. */
class BrazilianPhone implements ValidationRule
{
    public function validate(string $attribute, mixed $value, Closure $fail): void
    {
        if (! PhoneNumber::isValid(is_string($value) ? $value : null)) {
            $fail('Telefone inválido. Informe DDD e número válidos.');
        }
    }
}
