<?php

namespace App\Rules;

use App\Support\Platform\SubdomainValidator;
use Closure;
use Illuminate\Contracts\Validation\ValidationRule;

/**
 * Regra de validação de subdomínio: formato + reservados. A unicidade é validada
 * à parte (Rule::unique) e garantida no banco pela constraint UNIQUE.
 */
class Subdomain implements ValidationRule
{
    public function validate(string $attribute, mixed $value, Closure $fail): void
    {
        $s = (string) $value;

        if (! SubdomainValidator::isValidFormat($s)) {
            $fail('Subdomínio inválido: use 3 a 60 caracteres, apenas letras minúsculas, números e hífen.');

            return;
        }

        if (SubdomainValidator::isReserved($s)) {
            $fail('Este subdomínio é reservado e não pode ser utilizado.');
        }
    }
}
