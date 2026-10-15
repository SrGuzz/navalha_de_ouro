<?php

/*
|--------------------------------------------------------------------------
| PWA — manifesto por Host
|--------------------------------------------------------------------------
| Valores compartilhados do manifesto servido em /manifest.webmanifest. Hoje
| todas as barbearias usam os mesmos ícones e cores (não há upload de marca
| por tenant). Quando houver, o WebManifestBuilder é o único ponto a trocar:
| ícones e cores passam a vir do tenant, com estes valores como fallback.
*/

return [
    'theme_color' => '#101010',
    'background_color' => '#101010',

    'icons' => [
        ['src' => '/pwa-192x192.png?v=navalha-grade-2', 'sizes' => '192x192', 'type' => 'image/png', 'purpose' => 'any'],
        ['src' => '/pwa-512x512.png?v=navalha-grade-2', 'sizes' => '512x512', 'type' => 'image/png', 'purpose' => 'any'],
        ['src' => '/pwa-maskable-512x512.png?v=navalha-grade-2', 'sizes' => '512x512', 'type' => 'image/png', 'purpose' => 'maskable'],
    ],

    // Painel central (app.<domínio>).
    'platform' => [
        'name' => 'AW Code — Administração',
        'short_name' => 'AW Admin',
        'description' => 'Administração central da plataforma AW Code.',
    ],

    // Ambiente local (localhost/IP fora de produção): manifesto genérico.
    'local' => [
        'name' => 'Navalha de Ouro (local)',
        'short_name' => 'Navalha',
        'description' => 'Ambiente local de desenvolvimento.',
    ],

    // Cache curto: a mudança de nome da barbearia chega rápido a quem instala.
    'manifest_max_age' => (int) env('PWA_MANIFEST_MAX_AGE', 300),
];
