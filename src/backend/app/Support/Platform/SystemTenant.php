<?php

namespace App\Support\Platform;

use App\Enums\TenantStatus;
use App\Enums\WhatsAppMode;
use App\Models\Tenant;

/**
 * Tenant de SISTEMA usado apenas como CONTEXTO do OTP de onboarding (o cadastro
 * ocorre antes de existir tenant). Permite reutilizar 100% da infra de OTP/
 * WhatsApp (que é tenant-scoped) sem duplicar. É oculto nas listagens
 * (is_system) e usa o subdomínio reservado 'system'. whatsapp_mode = platform
 * → OTP sai pela conta central.
 */
class SystemTenant
{
    public static function get(): Tenant
    {
        return Tenant::firstOrCreate(
            ['id' => config('onboarding.system_tenant_id', '__platform__')],
            [
                'nome' => 'Plataforma (sistema)',
                'subdomain' => 'system',
                'slug' => 'system',
                'status' => TenantStatus::Active,
                'whatsapp_mode' => WhatsAppMode::Platform,
                'is_system' => true,
                'timezone' => config('tenant.timezone'),
            ],
        );
    }
}
