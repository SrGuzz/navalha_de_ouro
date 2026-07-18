<?php

namespace App\Http\Controllers\Api;

use App\Http\Controllers\Controller;
use App\Http\Resources\ProdutoResource;
use App\Models\Produto;
use Illuminate\Http\Request;

class ProdutoController extends Controller
{
    public function index()
    {
        return ProdutoResource::collection(Produto::orderBy('nome')->get());
    }

    public function update(Request $request, Produto $produto)
    {
        $data = $request->validate([
            'quantidade' => ['sometimes', 'integer', 'min:0'],
            'minimo' => ['sometimes', 'integer', 'min:0'],
            'custo' => ['sometimes', 'numeric'],
            'venda' => ['sometimes', 'nullable', 'numeric'],
        ]);

        $produto->update($data);

        return new ProdutoResource($produto->fresh());
    }
}
