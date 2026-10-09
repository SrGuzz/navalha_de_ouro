<?php

namespace App\Http\Middleware;

use Closure;
use Illuminate\Routing\Middleware\ThrottleRequests;

/**
 * `throttle:N,M` com contador PRÓPRIO de cada rota e de cada limite.
 *
 * O ThrottleRequests do Laravel identifica a requisição só pelo usuário ou pelo
 * IP: todas as rotas com limite numérico dividiam o mesmo contador, e um grupo
 * com throttle + a rota com outro throttle contavam a mesma requisição duas
 * vezes. No cadastro, as buscas de endereço e a checagem de e-mail gastavam o
 * limite de 6/min do envio do código, e o dono via "muitas tentativas" sem ter
 * pedido nenhum código. Os limitadores nomeados (`throttle:login`,
 * `throttle:otp`...) seguem pelo caminho original, com a chave que definem.
 */
class ThrottleRequestsPorRota extends ThrottleRequests
{
    public function handle($request, Closure $next, $maxAttempts = 60, $decayMinutes = 1, $prefix = '')
    {
        if (is_string($maxAttempts) && func_num_args() === 3 && $this->limiter->limiter($maxAttempts) !== null) {
            return parent::handle($request, $next, $maxAttempts);
        }

        return parent::handle($request, $next, $maxAttempts, $decayMinutes, $prefix.$maxAttempts.'/'.$decayMinutes.'|');
    }

    protected function resolveRequestSignature($request)
    {
        $rota = $request->route();

        return sha1(parent::resolveRequestSignature($request).'|'.$request->method().'|'.($rota?->uri() ?? $request->path()));
    }
}
