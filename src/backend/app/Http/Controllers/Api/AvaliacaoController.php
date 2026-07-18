<?php

namespace App\Http\Controllers\Api;

use App\Http\Controllers\Controller;
use App\Models\Avaliacao;
use Illuminate\Http\Request;

class AvaliacaoController extends Controller
{
    public function store(Request $request)
    {
        $data = $request->validate([
            'clienteId' => ['required', 'string'],
            'agendamentoId' => ['nullable', 'string'],
            'barbeiroId' => ['nullable', 'string'],
            'estrelas' => ['required', 'integer', 'min:1', 'max:5'],
            'comentario' => ['nullable', 'string'],
        ]);

        $avaliacao = Avaliacao::create([
            'cliente_id' => $data['clienteId'],
            'agendamento_id' => $data['agendamentoId'] ?? null,
            'barbeiro_id' => $data['barbeiroId'] ?? null,
            'estrelas' => $data['estrelas'],
            'comentario' => $data['comentario'] ?? null,
        ]);

        return response()->json(['id' => $avaliacao->id], 201);
    }
}
