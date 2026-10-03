<?php

namespace App\Http\Controllers\Api\Platform;

use App\Http\Controllers\Controller;
use App\Support\Platform\PlatformMetrics;
use Illuminate\Http\Request;

/**
 * Visão geral do SaaS. Tudo por AGREGAÇÃO no banco (COUNT/SUM/GROUP BY) — nunca
 * carrega coleções para contar. Tenant/SaasPlan/SaasSubscription não são
 * tenant-scoped (domínio de plataforma). Cálculos em PlatformMetrics.
 */
class DashboardController extends Controller
{
    public function index(PlatformMetrics $metrics)
    {
        return response()->json($metrics->atual());
    }

    /** Séries dos gráficos: últimos 30 dias (`dia`) ou 12 meses (`mes`). */
    public function series(Request $request, PlatformMetrics $metrics)
    {
        $data = $request->validate(['granularidade' => ['sometimes', 'in:dia,mes']]);

        return response()->json($metrics->series($data['granularidade'] ?? 'dia'));
    }
}
