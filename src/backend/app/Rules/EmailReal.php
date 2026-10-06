<?php

namespace App\Rules;

use Closure;
use Illuminate\Contracts\Validation\ValidationRule;
use Illuminate\Support\Facades\Validator;

/**
 * E-mail que pode de fato receber mensagens: formato RFC (`email:rfc`) e, quando
 * habilitado, domínio com registro DNS de e-mail (`email:dns`). Cada falha tem a
 * sua mensagem — formato errado e domínio inexistente pedem correções diferentes.
 */
class EmailReal implements ValidationRule
{
    public function validate(string $attribute, mixed $value, Closure $fail): void
    {
        if (! is_string($value) || Validator::make(['email' => $value], ['email' => 'email:rfc'])->fails()) {
            $fail('Formato de e-mail inválido. Confira se digitou certo.');

            return;
        }

        if (config('onboarding.email_dns_check', true)
            && Validator::make(['email' => $value], ['email' => 'email:dns'])->fails()) {
            $fail('O domínio deste e-mail não recebe mensagens. Confira se digitou certo.');
        }
    }
}
