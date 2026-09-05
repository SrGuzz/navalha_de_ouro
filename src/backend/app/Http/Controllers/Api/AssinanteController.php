<?php

namespace App\Http\Controllers\Api;

use App\Http\Controllers\Controller;
use App\Http\Resources\AssinanteResource;
use App\Models\Assinatura;
use App\Models\Cliente;
use Illuminate\Http\Request;

class AssinanteController extends Controller
{
    public function index(Request $request)
    {
        $query = Assinatura::query()->orderBy('cliente_nome');

        // Cliente vê só a PRÓPRIA assinatura; a equipe vê todas.
        $actor = $request->user();
        if ($actor instanceof Cliente) {
            $query->where('cliente_id', $actor->id);
        }

        return AssinanteResource::collection($query->get());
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
