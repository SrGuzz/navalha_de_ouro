<?php

namespace App\Http\Controllers\Api;

use App\Http\Controllers\Controller;
use App\Support\Rede\SiteDaRede;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;

/**
 * GET /api/rede — diretório público do site da rede, resolvido SÓ pelo Host
 * (<slug-da-rede>.<domínio-base>). Fora do grupo tenant: este Host não é uma
 * barbearia e não ganha contexto de tenant. Só nome/slug da rede e, das
 * unidades, nome, endereço, situação e o link do servidor.
 */
class SiteDaRedeController extends Controller
{
    public function __invoke(Request $request, SiteDaRede $site): JsonResponse
    {
        $rede = $site->redeAtivaDoHost($request->getHost());

        if ($rede === null) {
            return response()->json(['message' => 'Rede não encontrada.'], 404, ['Vary' => 'Host']);
        }

        // Sem cache (SecurityHeaders põe no-store em toda /api): suspensão, saída
        // da rede ou atraso da matriz valem no próximo pedido.
        return response()->json([
            'rede' => ['nome' => (string) $rede->nome, 'slug' => (string) $rede->slug],
            'unidades' => $site->unidades($rede),
        ], 200, ['Vary' => 'Host'], JSON_UNESCAPED_SLASHES | JSON_UNESCAPED_UNICODE);
    }
}
