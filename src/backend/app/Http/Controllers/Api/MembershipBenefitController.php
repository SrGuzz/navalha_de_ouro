<?php

namespace App\Http\Controllers\Api;

use App\Http\Controllers\Controller;
use App\Models\Cliente;
use App\Support\Memberships\MembershipEntitlementService;
use Illuminate\Http\Request;

class MembershipBenefitController extends Controller
{
    public function show(Request $request, MembershipEntitlementService $entitlements)
    {
        $actor = $request->user();

        $data = $request->validate([
            'servicoId' => ['nullable', 'string'],
            'data' => ['nullable', 'date'],
            'clienteId' => ['nullable', 'string'],
            // Hora escolhida (minutos do dia, fuso da barbearia): na rede, decide a data no fuso da origem.
            'inicioMin' => ['nullable', 'integer', 'min:0', 'max:1439'],
        ]);

        $cliente = $actor instanceof Cliente
            ? $actor
            : (! empty($data['clienteId']) ? Cliente::find($data['clienteId']) : null);
        abort_unless($cliente, 422, 'Selecione um cliente para consultar os benefícios do plano.');

        $beneficio = $entitlements->forService(
            $cliente,
            $data['servicoId'] ?? null,
            $data['data'] ?? null,
            false,
            null,
            isset($data['inicioMin']) ? (int) $data['inicioMin'] : null,
        );

        // Chaves internas (assinatura/serviço da origem do uso) não saem na API.
        return response()->json(array_filter($beneficio, fn ($chave) => ! str_starts_with($chave, '_'), ARRAY_FILTER_USE_KEY));
    }
}
