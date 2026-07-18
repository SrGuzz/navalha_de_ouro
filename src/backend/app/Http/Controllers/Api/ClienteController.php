<?php

namespace App\Http\Controllers\Api;

use App\Http\Controllers\Controller;
use App\Http\Resources\ClienteResource;
use App\Models\Cliente;
use Illuminate\Http\Request;

class ClienteController extends Controller
{
    public function index()
    {
        return ClienteResource::collection(Cliente::orderBy('nome')->get());
    }

    public function show(Cliente $cliente)
    {
        return new ClienteResource($cliente);
    }

    public function store(Request $request)
    {
        $data = $request->validate([
            'nome' => ['required', 'string', 'min:2'],
            'telefone' => ['required', 'string'],
            'email' => ['nullable', 'email'],
        ]);

        $cliente = Cliente::create([
            'barbearia_id' => config('barbearia.id'),
            'nome' => $data['nome'],
            'telefone' => $data['telefone'],
            'email' => $data['email'] ?? null,
            'cliente_desde' => now()->toDateString(),
            'visitas' => 0,
            'faltas' => 0,
            'fidelidade_selos' => 0,
            'creditos' => 0,
        ]);

        return (new ClienteResource($cliente))->response()->setStatusCode(201);
    }

    public function update(Request $request, Cliente $cliente)
    {
        $data = $request->validate([
            'nome' => ['sometimes', 'string'],
            'telefone' => ['sometimes', 'string'],
            'email' => ['sometimes', 'nullable', 'email'],
            'observacoes' => ['sometimes', 'nullable', 'string'],
            'planoId' => ['sometimes', 'nullable', 'string'],
            'fidelidadeSelos' => ['sometimes', 'integer'],
            'creditos' => ['sometimes', 'numeric'],
        ]);

        $cliente->update(array_filter([
            'nome' => $data['nome'] ?? null,
            'telefone' => $data['telefone'] ?? null,
            'email' => $data['email'] ?? null,
            'observacoes' => $data['observacoes'] ?? null,
            'plano_id' => $data['planoId'] ?? null,
            'fidelidade_selos' => $data['fidelidadeSelos'] ?? null,
            'creditos' => $data['creditos'] ?? null,
        ], fn ($v) => $v !== null));

        return new ClienteResource($cliente->fresh());
    }
}
