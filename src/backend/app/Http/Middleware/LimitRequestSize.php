<?php

namespace App\Http\Middleware;

use Closure;
use Illuminate\Http\Request;
use Symfony\Component\HttpFoundation\Response;

/** Rejeita corpos excessivos antes que controllers/validação aloquem trabalho. */
class LimitRequestSize
{
    public function handle(Request $request, Closure $next): Response
    {
        $maxBytes = max(1, (int) config('security.max_request_size_kb', 1024)) * 1024;
        $contentLength = $request->headers->get('Content-Length');

        $rawBody = $request->getContent();

        if ((is_numeric($contentLength) && (int) $contentLength > $maxBytes)
            || (is_string($rawBody) && strlen($rawBody) > $maxBytes)) {
            return response()->json([
                'message' => 'O corpo da requisição excede o limite permitido.',
            ], Response::HTTP_REQUEST_ENTITY_TOO_LARGE);
        }

        return $next($request);
    }
}
