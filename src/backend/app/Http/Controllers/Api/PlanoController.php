<?php

namespace App\Http\Controllers\Api;

use App\Http\Controllers\Controller;
use App\Http\Resources\PlanoResource;
use App\Models\Plano;
use App\Models\PlanoServico;
use Illuminate\Http\Request;

class PlanoController extends Controller
{
    public function index()
    {
        return PlanoResource::collection(
            Plano::with(['itens', 'assinaturas'])->orderBy('preco_mensal')->get()
        );
    }

    public function store(Request $request)
    {
        $data = $this->validatePlano($request);

        $plano = Plano::create([
            'barbearia_id' => config('barbearia.id'),
            'nome' => $data['nome'],
            'preco_mensal' => $data['precoMensal'],
            'ciclo' => $data['ciclo'] ?? 'mensal',
            'beneficios_extras' => $data['beneficiosExtras'] ?? null,
        ]);

        $this->syncItens($plano, $data['servicosIncluidos'] ?? []);

        return (new PlanoResource($plano->load(['itens', 'assinaturas'])))
            ->response()->setStatusCode(201);
    }

    public function update(Request $request, Plano $plano)
    {
        $data = $this->validatePlano($request, partial: true);

        $plano->update(array_filter([
            'nome' => $data['nome'] ?? null,
            'preco_mensal' => $data['precoMensal'] ?? null,
            'ciclo' => $data['ciclo'] ?? null,
            'beneficios_extras' => $data['beneficiosExtras'] ?? null,
        ], fn ($v) => $v !== null));

        if (array_key_exists('servicosIncluidos', $data)) {
            $plano->itens()->delete();
            $this->syncItens($plano, $data['servicosIncluidos']);
        }

        return new PlanoResource($plano->fresh()->load(['itens', 'assinaturas']));
    }

    private function validatePlano(Request $request, bool $partial = false): array
    {
        $req = $partial ? 'sometimes' : 'required';

        return $request->validate([
            'nome' => [$req, 'string'],
            'precoMensal' => [$req, 'numeric', 'min:0'],
            'ciclo' => ['sometimes', 'in:mensal,trimestral,anual'],
            'beneficiosExtras' => ['sometimes', 'nullable', 'string'],
            'servicosIncluidos' => ['sometimes', 'array'],
            'servicosIncluidos.*.servicoId' => ['nullable', 'string'],
            'servicosIncluidos.*.servicoNome' => ['nullable', 'string'],
            'servicosIncluidos.*.quantidade' => ['nullable'],
        ]);
    }

    private function syncItens(Plano $plano, array $itens): void
    {
        foreach ($itens as $item) {
            $qtd = $item['quantidade'] ?? null;
            PlanoServico::create([
                'plano_id' => $plano->id,
                'servico_id' => $item['servicoId'] ?? null,
                'servico_nome' => $item['servicoNome'] ?? '',
                'quantidade' => ($qtd === 'ilimitado' || $qtd === null) ? null : (int) $qtd,
            ]);
        }
    }
}
