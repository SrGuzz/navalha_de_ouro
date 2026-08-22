<?php

use Illuminate\Support\Facades\Route;

/*
|--------------------------------------------------------------------------
| Web (SPA host)
|--------------------------------------------------------------------------
| Em HML/produção (deploy single-service no Koyeb), o build do SPA é copiado
| para public/ e o Laravel entrega o index.html para as rotas do front
| (react-router). O servidor web tenta o arquivo estático primeiro; o que não
| casar cai aqui. As rotas de API ficam em routes/*.php (prefixo /api) e NÃO
| passam por este fallback.
*/
Route::fallback(function () {
    // /api/* nunca vira SPA: 404 JSON (o exceptions->shouldRenderJsonWhen cuida).
    if (request()->is('api/*')) {
        abort(404);
    }

    $spa = public_path('index.html');

    // Sem build do SPA (dev/testes, onde o front roda no Vite) → 404 normal.
    abort_unless(is_file($spa), 404);

    return response()->file($spa);
});
