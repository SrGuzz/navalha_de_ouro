<?php

namespace App\Enums;

/**
 * Como o tenant envia WhatsApp:
 * - Platform: usa a conta central da plataforma (compartilhada);
 * - Tenant: usa a conta própria da barbearia (whatsapp_accounts).
 */
enum WhatsAppMode: string
{
    case Platform = 'platform';
    case Tenant = 'tenant';
}
