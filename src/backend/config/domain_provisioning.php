<?php

return [
    // Desligado por padrão para desenvolvimento/testes. Em HML/produção, só
    // habilite depois de cadastrar os tokens abaixo no Secret Group.
    'enabled' => (bool) env('TENANT_DOMAIN_PROVISIONING_ENABLED', false),

    'northflank' => [
        'api_url' => env('NORTHFLANK_API_URL', 'https://api.northflank.com/v1'),
        'token' => env('NORTHFLANK_API_TOKEN'),
        'team_id' => env('NORTHFLANK_TEAM_ID'),
        'domain' => env('NORTHFLANK_DOMAIN', env('TENANT_DOMAIN')),
        'project_id' => env('NORTHFLANK_PROJECT_ID'),
        'service_id' => env('NORTHFLANK_SERVICE_ID', 'web'),
        // A API usa o nome público da porta, não o número interno 8000.
        'port_name' => env('NORTHFLANK_PORT_NAME', 'http'),
    ],

    'cloudflare' => [
        'api_url' => env('CLOUDFLARE_API_URL', 'https://api.cloudflare.com/client/v4'),
        'token' => env('CLOUDFLARE_API_TOKEN'),
        'zone_id' => env('CLOUDFLARE_ZONE_ID'),
    ],

    'health_path' => env('TENANT_PROVISIONING_HEALTH_PATH', '/api/health'),
];
