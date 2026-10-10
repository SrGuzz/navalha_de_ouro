<?php

namespace App\Http\Controllers\Api;

use App\Http\Controllers\Controller;
use App\Models\User;
use App\Support\CurrentTenant;
use App\Support\Tenant\Comissoes;
use Illuminate\Http\Request;
use Illuminate\Support\Carbon;

/**
 * Comissões do período (padrão: mês corrente até hoje, no fuso da barbearia).
 * Dono e gerente veem a equipe; o barbeiro vê só a própria comissão.
 */
class ComissaoController extends Controller
{
    public function index(Request $request)
    {
        $hoje = Carbon::now(app(CurrentTenant::class)->timezone());
        $data = $request->validate([
            'de' => ['sometimes', 'date'],
            'ate' => ['sometimes', 'date', 'after_or_equal:de'],
        ]);
        $de = $data['de'] ?? $hoje->copy()->startOfMonth()->toDateString();
        $ate = $data['ate'] ?? $hoje->toDateString();

        /** @var User $user */
        $user = $request->user();
        $somenteBarbeiro = $user->hasRole('barbeiro') ? (string) $user->barbeiro_id : null;
        if ($somenteBarbeiro === '') {
            // Login de barbeiro sem profissional vinculado: não há o que mostrar.
            return response()->json(['periodo' => ['de' => $de, 'ate' => $ate], 'barbeiros' => []]);
        }

        return response()->json([
            'periodo' => ['de' => $de, 'ate' => $ate],
            'barbeiros' => Comissoes::porBarbeiro($de, $ate, $somenteBarbeiro),
        ]);
    }
}
