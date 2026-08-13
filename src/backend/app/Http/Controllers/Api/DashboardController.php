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

        // Bloqueio não é atendimento; cancelado não chegou a acontecer — nenhum
        // dos dois entra na contagem nem na base da taxa de no-show.
        $naoAtendimento = ['bloqueio', 'cancelado'];

        $agendamentosHoje = Agendamento::whereDate('data', $hoje)
            ->whereNotIn('status', $naoAtendimento)
            ->count();

        $noShow = Agendamento::where('status', 'noshow')->count();
        $total = max(Agendamento::whereNotIn('status', $naoAtendimento)->count(), 1);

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
