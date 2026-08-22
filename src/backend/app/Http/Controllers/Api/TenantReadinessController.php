<?php

namespace App\Http\Controllers\Api;

use App\Http\Controllers\Controller;
use App\Support\CurrentTenant;
use App\Support\Tenant\TenantReadinessService;

/**
 * Estado de prontidão do tenant, DERIVADO dos dados (não de flags do frontend).
 * Alimenta o checklist de "Primeiros passos" e o gate de "pronto para agendar".
 */
class TenantReadinessController extends Controller
{
    public function index()
    {
        $tenant = app(CurrentTenant::class)->getOrFail();
        $checks = TenantReadinessService::for($tenant)->checks();

        return response()->json([
            'checks' => $checks,
            'bookingReady' => $checks['booking_ready'],
            // Concluído quando o obrigatório está pronto (serviço + barbeiro +
            // horário). WhatsApp próprio e pagamento online são opcionais.
            'completed' => $checks['booking_ready'],
        ]);
    }
}
