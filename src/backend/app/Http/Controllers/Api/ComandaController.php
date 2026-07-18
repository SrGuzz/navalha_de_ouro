<?php

namespace App\Http\Controllers\Api;

use App\Http\Controllers\Controller;
use App\Http\Resources\ComandaResource;
use App\Models\Comanda;
use Illuminate\Http\Request;

class ComandaController extends Controller
{
    public function index()
    {
        return ComandaResource::collection(
            Comanda::with('itens')->orderBy('numero')->get()
        );
    }

    public function update(Request $request, Comanda $comanda)
    {
        $data = $request->validate([
            'status' => ['sometimes', 'in:aberta,fechada'],
        ]);

        $comanda->update($data);

        return new ComandaResource($comanda->fresh()->load('itens'));
    }
}
