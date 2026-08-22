<?php

namespace App\Support;

use Illuminate\Http\Request;

/**
 * IP do cliente CONFIÁVEL atrás do edge do Koyeb.
 *
 * O Koyeb ANEXA o IP de quem conectou ao FINAL do X-Forwarded-For e certifica
 * apenas esse último ("the last IP ... is the only IP we can certify as valid").
 * Como usamos TRUSTED_PROXIES=* (não há faixa estável de proxy p/ whitelist),
 * request()->ip() pega o PRIMEIRO segmento do X-Forwarded-For — que o cliente
 * pode FORJAR. Para chaves de rate limit (fator sensível a fraude) usamos o
 * ÚLTIMO segmento, não falsificável pelo cliente.
 *
 * Fora do Koyeb (dev/local/testes sem proxy), sem X-Forwarded-For, cai para
 * request()->ip().
 */
class RequestIp
{
    public static function trusted(Request $request): string
    {
        $xff = $request->headers->get('X-Forwarded-For');

        if (is_string($xff) && $xff !== '') {
            $parts = array_values(array_filter(array_map('trim', explode(',', $xff))));
            if ($parts !== []) {
                // Último = o que o Koyeb anexou (o cliente não consegue alterar).
                return end($parts);
            }
        }

        return $request->ip() ?? '0.0.0.0';
    }
}
