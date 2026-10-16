<?php

namespace App\Http\Controllers\Api;

use App\Http\Controllers\Controller;
use App\Models\Cliente;
use App\Support\Rede\VinculoDoPlano;
use Illuminate\Http\Request;

/**
 * Plano em várias unidades, do lado do CLIENTE. Na origem: ver onde o plano
 * vale, gerar o código e desfazer vínculos. Na filial (outro login): usar o
 * código, ver o saldo mínimo e desfazer o vínculo. Equipe não usa estas rotas
 * (consulta o benefício por /api/assinatura/beneficio com clienteId).
 */
class VinculoRedeController extends Controller
{
    public function origem(Request $request, VinculoDoPlano $vinculos)
    {
        return response()->json($vinculos->resumoNaOrigem($this->cliente($request)));
    }

    public function gerarCodigo(Request $request, VinculoDoPlano $vinculos)
    {
        $cliente = $this->cliente($request);
        $data = $request->validate(
            ['unidadeId' => ['required', 'string']],
            ['unidadeId.required' => 'Escolha a unidade onde vai usar o plano.'],
        );

        return response()->json($vinculos->gerarCodigo($cliente, $data['unidadeId']), 201);
    }

    public function revogarNaOrigem(Request $request, string $unidade, VinculoDoPlano $vinculos)
    {
        $cliente = $this->cliente($request);
        $vinculos->revogarNaOrigem($cliente, $unidade);

        return response()->json($vinculos->resumoNaOrigem($cliente));
    }

    public function filial(Request $request, VinculoDoPlano $vinculos)
    {
        return response()->json($vinculos->resumoNaFilial($this->cliente($request)));
    }

    public function resgatar(Request $request, VinculoDoPlano $vinculos)
    {
        $cliente = $this->cliente($request);
        $data = $request->validate(
            ['codigo' => ['required', 'string', 'max:32']],
            ['codigo.required' => 'Informe o código gerado na unidade onde você assina.'],
        );

        return response()->json($vinculos->resgatar($cliente, $data['codigo']));
    }

    public function revogarNaFilial(Request $request, VinculoDoPlano $vinculos)
    {
        $cliente = $this->cliente($request);
        $vinculos->revogarNaFilial($cliente);

        return response()->json($vinculos->resumoNaFilial($cliente));
    }

    private function cliente(Request $request): Cliente
    {
        $actor = $request->user();
        abort_unless($actor instanceof Cliente, 403, 'Apenas clientes podem usar o plano em outras unidades.');

        return $actor;
    }
}
