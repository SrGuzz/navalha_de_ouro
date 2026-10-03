<?php

namespace App\Support\Tenant;

/** Que superfície da plataforma um Host representa. */
enum HostContext: string
{
    /** Domínio-base e www: site institucional (sem tenant). */
    case Corporate = 'corporate';

    /** app.<domínio>: administração central da plataforma. */
    case Platform = 'platform';

    /** <barbearia>.<domínio> (ou o fallback de desenvolvimento): uma barbearia. */
    case Tenant = 'tenant';
}
