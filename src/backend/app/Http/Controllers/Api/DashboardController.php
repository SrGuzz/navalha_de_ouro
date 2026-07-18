<?php

namespace App\Http\Controllers\Api;

use App\Http\Controllers\Controller;
use App\Models\Agendamento;
use App\Models\Assinatura;
use App\Models\Plano;
use App\Models\Produto;

class DashboardController extends Controller
{
    public function index()
    {
        $hoje = now()->toDateString();

        $agendamentosHoje = Agendamento::whereDate('data', $hoje)
            ->where('status', '!=', 'bloqueio')
            ->count();

        $noShow = Agendamento::where('status', 'noshow')->count();
        $total = max(Agendamento::where('status', '!=', 'bloqueio')->count(), 1);

        $mrr = Assinatura::where('status', 'ativo')->get()->sum(function (Assinatura $a) {
            return optional(Plano::find($a->plano_id))->preco_mensal ?? 0;
        });

        $estoqueBaixo = Produto::whereColumn('quantidade', '<', 'minimo')->count();

        return response()->json([
            'agendamentosHoje' => $agendamentosHoje,
            'assinantesAtivos' => Assinatura::where('status', 'ativo')->count(),
            'mrr' => round($mrr, 2),
            'inadimplentes' => Assinatura::where('status', 'inadimplente')->count(),
            'taxaNoShow' => round(($noShow / $total) * 100, 1),
            'estoqueBaixo' => $estoqueBaixo,
        ]);
    }
}
