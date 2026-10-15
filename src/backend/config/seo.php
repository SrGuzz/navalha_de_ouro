<?php

/*
| SEO e descoberta por buscadores e IAs (HTML inicial, robots.txt, sitemap.xml
| e llms.txt são montados pelo Laravel por Host: site institucional, painel da
| plataforma ou site de cada barbearia). Ver docs/seo.md.
*/

return [
    // false = nenhuma página vai para a busca (noindex em tudo), para ambientes de
    // teste que não devem aparecer no Google. O rastreamento continua liberado,
    // para os buscadores verem o noindex.
    'indexar' => (bool) env('SEO_PERMITIR_INDEXACAO', true),

    // Verificação de propriedade por meta tag (só no site institucional). Prefira
    // a verificação por DNS (propriedade de domínio), que cobre todos os
    // subdomínios das barbearias. Deixe vazio quando não usar.
    'google_site_verification' => env('SEO_GOOGLE_SITE_VERIFICATION'),
    'bing_site_verification' => env('SEO_BING_SITE_VERIFICATION'),

    'contato_email' => env('SEO_CONTATO_EMAIL', 'contato@navalhacode.com.br'),

    // Imagem padrão de compartilhamento (caminho público do build do SPA).
    'imagem' => '/pwa-512x512.png?v=navalha-grade-2',

    // Dados das páginas públicas ficam em cache (segundos) para não consultar o
    // banco a cada visita; mudanças na barbearia aparecem depois desse tempo.
    'cache_segundos' => (int) env('SEO_CACHE_SECONDS', 300),

    // index.html do build do SPA (null = public/index.html). Os testes trocam.
    'spa_index' => null,
];
