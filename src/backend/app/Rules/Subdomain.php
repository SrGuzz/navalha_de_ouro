<?php

namespace App\Rules;

use App\Models\Organization;
use App\Support\Platform\SubdomainValidator;
use Closure;
use Illuminate\Contracts\Validation\ValidationRule;

/**
 * Regra de validação de subdomínio: formato + reservados + endereço de rede. A
 * unicidade entre barbearias é validada à parte (Rule::unique) e garantida no
 * banco pela constraint UNIQUE; a corrida barbearia × rede é fechada na gravação
 * (SubdomainValidator::reservar).
 */
class Subdomain implements ValidationRule
{
    /** @param  string|null  $ignorarOrganizacao  rede que está mantendo o próprio endereço */
    public function __construct(private readonly ?string $ignorarOrganizacao = null) {}

    public function validate(string $attribute, mixed $value, Closure $fail): void
    {
        $s = (string) $value;

        if (! SubdomainValidator::isValidFormat($s)) {
            $fail('Subdomínio inválido: use 3 a 60 caracteres, apenas letras minúsculas, números e hífen.');

            return;
        }

        if (SubdomainValidator::isReserved($s)) {
            $fail('Este subdomínio é reservado e não pode ser utilizado.');

            return;
        }

        // O endereço público de uma rede ocupa o mesmo espaço dos subdomínios.
        if (Organization::where('slug', $s)
            ->when($this->ignorarOrganizacao, fn ($q) => $q->whereKeyNot($this->ignorarOrganizacao))->exists()) {
            $fail('Este endereço já é usado por uma rede de barbearias.');
        }
    }
}
