<?php

namespace App\Http\Controllers\Api;

use App\Http\Controllers\Controller;
use App\Http\Resources\AssinanteResource;
use App\Models\Assinatura;
use Illuminate\Http\Request;

class AssinanteController extends Controller
{
    public function index()
    {
        return AssinanteResource::collection(Assinatura::orderBy('cliente_nome')->get());
    }

    public function update(Request $request, Assinatura $assinante)
    {
        $data = $request->validate([
            'status' => ['sometimes', 'in:ativo,inadimplente,cancelado'],
            'usoCicloLabel' => ['sometimes', 'string'],
            'proximaCobranca' => ['sometimes', 'string'],
        ]);

        $assinante->update(array_filter([
            'status' => $data['status'] ?? null,
            'uso_ciclo_label' => $data['usoCicloLabel'] ?? null,
            'proxima_cobranca' => $data['proximaCobranca'] ?? null,
        ], fn ($v) => $v !== null));

        return new AssinanteResource($assinante->fresh());
    }
}
