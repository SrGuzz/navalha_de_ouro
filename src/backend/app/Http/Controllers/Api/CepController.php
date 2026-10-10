<?php

namespace App\Http\Controllers\Api;

use App\Http\Controllers\Controller;
use App\Support\Endereco\CepException;
use App\Support\Endereco\ViaCep;
use Illuminate\Http\JsonResponse;

/**
 * Busca de CEP para o formulário de endereço da barbearia. Só devolve rua,
 * bairro, cidade e UF; o dono completa número e complemento e pode editar tudo.
 */
class CepController extends Controller
{
    public function show(string $cep, ViaCep $viaCep): JsonResponse
    {
        try {
            return response()->json($viaCep->buscar($cep));
        } catch (CepException $e) {
            return response()->json(['message' => $e->getMessage(), 'code' => $e->codigo], $e->status());
        }
    }
}
