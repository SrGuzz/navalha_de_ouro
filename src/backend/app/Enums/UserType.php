<?php

namespace App\Enums;

/**
 * Tipo de usuário. A distinção é EXPLÍCITA — ter tenant_id null não concede,
 * por si só, privilégios de plataforma.
 *
 * - Tenant: usuário operacional de uma barbearia (tenant_id obrigatório).
 * - PlatformAdmin: administrador da plataforma (tenant_id null).
 */
enum UserType: string
{
    case Tenant = 'tenant';
    case PlatformAdmin = 'platform_admin';
}
