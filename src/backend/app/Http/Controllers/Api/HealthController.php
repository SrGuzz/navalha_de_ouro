<?php

namespace App\Http\Controllers\Api;

use App\Http\Controllers\Controller;
use App\Support\RequestIp;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Cache;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Str;
use Throwable;

/**
 * Health checks para o balanceador/monitoração. Diferencia liveness (o processo
 * está de pé?) de readiness (dá para receber tráfego? dependências ok?).
 * NUNCA expõe versões, segredos ou detalhes internos sensíveis.
 */
class HealthController extends Controller
{
    /** Liveness — o processo responde. Não toca dependências. */
    public function live()
    {
        return response()->json(['status' => 'ok']);
    }

    /**
     * Readiness — banco e cache precisam responder. Falha → 503, para o proxy
     * tirar a instância da rotação sem derrubar tudo.
     */
    public function ready()
    {
        $checks = [
            'database' => $this->check(fn () => DB::connection()->select('select 1')),
            'cache' => $this->check(function () {
                $token = 'health:'.Str::random(8);
                Cache::put($token, '1', 5);
                $ok = Cache::get($token) === '1';
                Cache::forget($token);

                return $ok;
            }),
        ];

        $ok = ! in_array(false, array_values($checks), true);

        return response()->json([
            'status' => $ok ? 'ok' : 'degraded',
            'checks' => $checks,
        ], $ok ? 200 : 503);
    }

    /**
     * Diagnóstico de proxy/headers — para validar no Koyeb REAL como chegam
     * X-Forwarded-*. DESABILITADO por padrão: só responde se DIAGNOSTICS_TOKEN
     * estiver setado E o header X-Diagnostics-Token bater. Não expõe segredos —
     * só metadados da própria requisição. Remova o env após validar.
     */
    public function requestInfo(Request $request)
    {
        $token = (string) env('DIAGNOSTICS_TOKEN', '');
        $enviado = (string) $request->header('X-Diagnostics-Token', '');
        abort_unless($token !== '' && hash_equals($token, $enviado), 404);

        return response()->json([
            'ip_request' => $request->ip(),          // 1º XFF (com *): forjável
            'ip_trusted' => RequestIp::trusted($request), // último XFF (Koyeb): confiável
            'ips_chain' => $request->ips(),          // cadeia como o Symfony vê
            'host' => $request->getHost(),       // usado pelo TenantResolver
            'scheme' => $request->getScheme(),
            'secure' => $request->isSecure(),      // depende de X-Forwarded-Proto
            'xff_present' => $request->headers->has('X-Forwarded-For'),
            'xfh_present' => $request->headers->has('X-Forwarded-Host'),
            'xfp_present' => $request->headers->has('X-Forwarded-Proto'),
        ]);
    }

    private function check(callable $probe): bool
    {
        try {
            $result = $probe();

            return $result === false ? false : true;
        } catch (Throwable) {
            return false;
        }
    }
}
