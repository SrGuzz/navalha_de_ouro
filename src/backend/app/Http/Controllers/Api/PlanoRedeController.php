<?php

namespace App\Http\Controllers\Api;

use App\Http\Controllers\Controller;
use App\Models\Plano;
use App\Support\Rede\MapeamentoDoPlano;
use Illuminate\Http\Request;

/** Dono da origem: unidades da rede e serviços locais onde o plano vale. */
class PlanoRedeController extends Controller
{
    public function show(Plano $plano, MapeamentoDoPlano $mapeamento)
    {
        return response()->json($mapeamento->mostrar($plano));
    }

    public function update(Request $request, Plano $plano, MapeamentoDoPlano $mapeamento)
    {
        $data = $request->validate([
            'mapeamentos' => ['present', 'array', 'max:500'],
            'mapeamentos.*' => ['array'],
            'mapeamentos.*.unidadeId' => ['required', 'string'],
            'mapeamentos.*.servicoOrigemId' => ['required', 'string'],
            'mapeamentos.*.servicoLocalId' => ['required', 'string'],
        ], [
            'mapeamentos.present' => 'Envie a lista de serviços por unidade.',
            'mapeamentos.*.*.required' => 'Escolha a unidade e os dois serviços de cada ligação.',
        ]);

        return response()->json($mapeamento->salvar($plano, array_values($data['mapeamentos'])));
    }
}
