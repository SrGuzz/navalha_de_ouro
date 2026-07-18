<?php

namespace App\Http\Controllers\Api;

use App\Http\Controllers\Controller;
use App\Http\Resources\ServicoResource;
use App\Models\Servico;
use Illuminate\Http\Request;

class ServicoController extends Controller
{
    public function index()
    {
        return ServicoResource::collection(Servico::orderBy('created_at')->get());
    }

    public function store(Request $request)
    {
        $data = $request->validate([
            'nome' => ['required', 'string'],
            'duracaoMin' => ['required', 'integer', 'min:5'],
            'preco' => ['required', 'numeric', 'min:0'],
            'comissaoPct' => ['required', 'integer', 'min:0', 'max:100'],
            'tipo' => ['required', 'in:servico,combo'],
            'ativo' => ['boolean'],
            'cobrePorAssinatura' => ['boolean'],
        ]);

        $servico = Servico::create([
            'barbearia_id' => config('barbearia.id'),
            'nome' => $data['nome'],
            'duracao_min' => $data['duracaoMin'],
            'preco' => $data['preco'],
            'comissao_pct' => $data['comissaoPct'],
            'tipo' => $data['tipo'],
            'ativo' => $data['ativo'] ?? true,
            'cobre_por_assinatura' => $data['cobrePorAssinatura'] ?? false,
        ]);

        return (new ServicoResource($servico))->response()->setStatusCode(201);
    }

    public function update(Request $request, Servico $servico)
    {
        $data = $request->validate([
            'nome' => ['sometimes', 'string'],
            'duracaoMin' => ['sometimes', 'integer'],
            'preco' => ['sometimes', 'numeric'],
            'comissaoPct' => ['sometimes', 'integer'],
            'tipo' => ['sometimes', 'in:servico,combo'],
            'ativo' => ['sometimes', 'boolean'],
            'cobrePorAssinatura' => ['sometimes', 'boolean'],
        ]);

        $servico->update(array_filter([
            'nome' => $data['nome'] ?? null,
            'duracao_min' => $data['duracaoMin'] ?? null,
            'preco' => $data['preco'] ?? null,
            'comissao_pct' => $data['comissaoPct'] ?? null,
            'tipo' => $data['tipo'] ?? null,
            'ativo' => array_key_exists('ativo', $data) ? $data['ativo'] : null,
            'cobre_por_assinatura' => array_key_exists('cobrePorAssinatura', $data) ? $data['cobrePorAssinatura'] : null,
        ], fn ($v) => $v !== null));

        return new ServicoResource($servico->fresh());
    }
}
