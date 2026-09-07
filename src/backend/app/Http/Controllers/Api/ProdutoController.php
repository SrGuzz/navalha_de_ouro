<?php

namespace App\Http\Controllers\Api;

use App\Http\Controllers\Controller;
use App\Http\Resources\ProdutoResource;
use App\Models\Produto;
use Illuminate\Http\Request;
use Illuminate\Validation\Rule;

class ProdutoController extends Controller
{
    public function index()
    {
        return ProdutoResource::collection(Produto::orderBy('nome')->get());
    }

    public function store(Request $request)
    {
        $data = $request->validate([
            'nome' => ['required', 'string', 'min:2', 'max:120'],
            'categoria' => ['required', Rule::in(['revenda', 'insumo'])],
            'quantidade' => ['sometimes', 'integer', 'min:0'],
            'minimo' => ['sometimes', 'integer', 'min:0'],
            'custo' => ['sometimes', 'numeric', 'min:0'],
            'venda' => ['sometimes', 'nullable', 'numeric', 'min:0'],
        ], $this->mensagens());

        // tenant_id é preenchido pelo BelongsToTenant; id vira ULID (HasStringId).
        $produto = Produto::create([
            'nome' => $data['nome'],
            'categoria' => $data['categoria'],
            'quantidade' => $data['quantidade'] ?? 0,
            'minimo' => $data['minimo'] ?? 0,
            'custo' => $data['custo'] ?? 0,
            'venda' => $data['venda'] ?? null,
        ]);

        return (new ProdutoResource($produto))->response()->setStatusCode(201);
    }

    public function update(Request $request, Produto $produto)
    {
        $data = $request->validate([
            'nome' => ['sometimes', 'string', 'min:2', 'max:120'],
            'categoria' => ['sometimes', Rule::in(['revenda', 'insumo'])],
            'quantidade' => ['sometimes', 'integer', 'min:0'],
            'minimo' => ['sometimes', 'integer', 'min:0'],
            'custo' => ['sometimes', 'numeric', 'min:0'],
            'venda' => ['sometimes', 'nullable', 'numeric', 'min:0'],
        ], $this->mensagens());

        $produto->update($data);

        return new ProdutoResource($produto->fresh());
    }

    public function destroy(Produto $produto)
    {
        $produto->delete();

        return response()->noContent();
    }

    /**
     * @return array<string, string>
     */
    private function mensagens(): array
    {
        return [
            'nome.required' => 'Informe o nome do produto.',
            'nome.min' => 'O nome deve ter ao menos 2 caracteres.',
            'categoria.required' => 'Selecione a categoria.',
            'categoria.in' => 'Categoria inválida.',
            'quantidade.integer' => 'Quantidade inválida.',
            'minimo.integer' => 'Estoque mínimo inválido.',
            'custo.numeric' => 'Custo inválido.',
            'venda.numeric' => 'Preço de venda inválido.',
        ];
    }
}
