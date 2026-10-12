<?php

namespace App\Http\Controllers\Api;

use App\Http\Controllers\Controller;
use App\Support\CurrentTenant;
use App\Support\Relatorios\RelatorioDoPainel;
use App\Support\Relatorios\RelatoriosDeAssinaturas;
use App\Support\Relatorios\RelatoriosDeComissoes;
use App\Support\Relatorios\RelatoriosDeFaturamento;
use App\Support\Relatorios\RelatoriosDeOcupacao;
use App\Support\Relatorios\RelatoriosDeProdutos;
use Carbon\Carbon;
use Illuminate\Http\Request;

/**
 * Relatórios › Faturamento, Ocupação, Comissões, Assinaturas e Produtos: uma
 * aba por pedido (`/api/relatorios/{grupo}/{relatorio}`), calculada dos dados
 * reais do período. Clientes tem o próprio controller (RelatorioClientesController).
 *
 * Faturamento, Ocupação e Comissões valem para todo plano; Assinaturas e
 * Produtos fazem parte dos relatórios avançados (`advanced_reports`).
 */
class RelatorioPainelController extends Controller
{
    /** @var array<string, class-string<RelatorioDoPainel>> */
    public const GRUPOS = [
        'faturamento' => RelatoriosDeFaturamento::class,
        'ocupacao' => RelatoriosDeOcupacao::class,
        'comissoes' => RelatoriosDeComissoes::class,
        'assinaturas' => RelatoriosDeAssinaturas::class,
        'produtos' => RelatoriosDeProdutos::class,
    ];

    /** Grupos que exigem o recurso `advanced_reports` (Clientes também). */
    public const AVANCADOS = ['clientes', 'assinaturas', 'produtos'];

    public function show(Request $request, string $grupo, string $relatorio)
    {
        $classe = self::GRUPOS[$grupo] ?? null;
        abort_unless($classe && in_array($relatorio, $classe::relatorios(), true), 404, 'Relatório não encontrado.');
        $data = $request->validate([
            'de' => ['required', 'date_format:Y-m-d'],
            'ate' => ['required', 'date_format:Y-m-d', 'after_or_equal:de'],
            'profissional' => ['sometimes', 'nullable', 'string', 'max:64'],
        ], [
            'de.required' => 'Informe o início do período.',
            'ate.required' => 'Informe o fim do período.',
            'ate.after_or_equal' => 'O fim do período precisa ser depois do início.',
        ]);
        if (Carbon::parse($data['de'])->diffInDays(Carbon::parse($data['ate'])) > 366) {
            abort(422, 'Escolha um período de até 1 ano.');
        }

        $tenant = app(CurrentTenant::class)->getOrFail();
        abort_if(
            in_array($grupo, self::AVANCADOS, true) && ! $tenant->hasFeature('advanced_reports'),
            403,
            'Este relatório faz parte dos relatórios avançados. Altere o plano em Faturas para liberar.',
        );

        $relatorios = new $classe($tenant, $data['de'], $data['ate'], ['profissional' => $data['profissional'] ?? null]);

        return response()->json($relatorios->gerar($relatorio));
    }
}
