<?php

namespace App\Support\WhatsApp;

use App\Enums\WhatsAppMode;
use App\Models\Tenant;
use App\Models\WhatsAppAccount;
use App\Support\CurrentTenant;

/**
 * O envio de WhatsApp está configurado para esta barbearia? Mesma regra do
 * WhatsAppManager: conta central exige as credenciais da plataforma; número
 * próprio exige conta ativa completa. Não garante entrega (modelo aprovado,
 * número válido): só que o sistema vai tentar enviar.
 */
class WhatsAppStatus
{
    public static function configurado(Tenant $tenant): bool
    {
        $modo = $tenant->whatsapp_mode ?? WhatsAppMode::Platform;
        if ($modo !== WhatsAppMode::Tenant) {
            return filled(config('whatsapp.platform.phone_number_id')) && filled(config('whatsapp.platform.access_token'));
        }

        $conta = app(CurrentTenant::class)->run($tenant, fn () => WhatsAppAccount::first());

        return $conta !== null && $conta->status === 'active' && filled($conta->access_token) && filled($conta->phone_number_id);
    }
}
