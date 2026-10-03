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

    // Não transforme probes de arquivos internos em uma resposta 200 do SPA.
    // Além de evitar falso positivo em scanners, reduz fingerprinting.
    if (request()->is(
        '.env', '.env.*', '.git/*', 'composer.*', 'artisan',
        'storage/*', 'vendor/*', 'server-status'
    )) {
        abort(404);
    }

    $spa = public_path('index.html');

    // Sem build do SPA (dev/testes, onde o front roda no Vite) → 404 normal.
    abort_unless(is_file($spa), 404);

    // O shell sempre revalida: depois de um deploy o navegador pega o index.html
    // novo (que aponta para os assets novos) em vez de um HTML velho.
    return response()->file($spa, ['Cache-Control' => 'no-cache']);
});
