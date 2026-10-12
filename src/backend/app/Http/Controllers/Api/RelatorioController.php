<?php

namespace App\Http\Controllers\Api;

use App\Http\Controllers\Controller;
use App\Support\CurrentTenant;
use Carbon\Carbon;
use Illuminate\Http\Request;

/**
 * Acesso aos Relatórios: quais grupos o plano libera. Os números de cada aba
 * vêm de `/api/relatorios/{grupo}/{relatorio}` (RelatorioPainelController) e
 * `/api/relatorios/clientes/{relatorio}` (RelatorioClientesController); a tela
 * só busca a aba aberta.
 */
class RelatorioController extends Controller
{
    /** Relatórios que exigem o recurso `advanced_reports` do plano. */
    public const AVANCADOS = RelatorioPainelController::AVANCADOS;

    public function index(Request $request)
    {
        $data = $request->validate([
            'de' => ['required', 'date'],
            'ate' => ['required', 'date', 'after_or_equal:de'],
        ]);

        $avancado = app(CurrentTenant::class)->getOrFail()->hasFeature('advanced_reports');

        return response()->json([
            'periodo' => ['de' => Carbon::parse($data['de'])->toDateString(), 'ate' => Carbon::parse($data['ate'])->toDateString()],
            'avancado' => $avancado,
            'bloqueados' => $avancado ? [] : self::AVANCADOS,
        ]);
    }
}
