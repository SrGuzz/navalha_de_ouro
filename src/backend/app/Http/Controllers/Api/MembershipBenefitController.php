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
        ]);

        $cliente = $actor instanceof Cliente
            ? $actor
            : (! empty($data['clienteId']) ? Cliente::find($data['clienteId']) : null);
        abort_unless($cliente, 422, 'Selecione um cliente para consultar os benefícios do plano.');

        return response()->json(
            $entitlements->forService($cliente, $data['servicoId'] ?? null, $data['data'] ?? null),
        );
    }
}
