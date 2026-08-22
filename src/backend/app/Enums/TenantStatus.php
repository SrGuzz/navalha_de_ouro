<?php

namespace App\Enums;

/** Situação de um tenant (barbearia) dentro do SaaS. */
enum TenantStatus: string
{
    case Active = 'active';
    case Inactive = 'inactive';
    case Suspended = 'suspended';
    case Canceled = 'canceled';

    /** Só tenants ativos podem operar (agendar, logar, etc.). */
    public function podeOperar(): bool
    {
        return $this === self::Active;
    }
}
