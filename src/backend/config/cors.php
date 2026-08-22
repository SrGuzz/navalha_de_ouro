<?php

/*
|--------------------------------------------------------------------------
| CORS
|--------------------------------------------------------------------------
| Autenticação é por token Bearer (Sanctum) — não usamos cookies cross-site.
| Ainda assim NUNCA usamos "*": as origens são explícitas (SPA + admin) e os
| subdomínios de tenant entram por um PADRÃO derivado do domínio-base, não por
| curinga aberto. Tudo vem de env para não hardcodar o domínio de homologação.
*/

$origins = array_values(array_filter(array_unique(array_merge(
    [env('FRONTEND_URL')],
    array_filter(explode(',', (string) env('CORS_ALLOWED_ORIGINS', ''))),
    // Dev local por conveniência (só fora de produção).
    env('APP_ENV') === 'production' ? [] : ['http://localhost:5173', 'http://127.0.0.1:5173'],
))));

// Padrões de origem para os subdomínios de tenant. Deriva de CORS_ALLOWED_ORIGIN_PATTERNS
// (lista de regex) ou, na ausência, do TENANT_DOMAIN → https://<qualquer-sub>.<dominio>.
$patterns = array_filter(explode(',', (string) env('CORS_ALLOWED_ORIGIN_PATTERNS', '')));

if ($patterns === [] && ($dominio = (string) env('TENANT_DOMAIN')) !== '') {
    $escapado = preg_quote($dominio, '#');
    $patterns[] = '#^https://([a-z0-9-]+\.)+'.$escapado.'$#i';
}

return [

    'paths' => ['api/*', 'sanctum/csrf-cookie', 'login', 'logout'],

    'allowed_methods' => ['GET', 'POST', 'PATCH', 'PUT', 'DELETE', 'OPTIONS'],

    'allowed_origins' => $origins,

    'allowed_origins_patterns' => $patterns,

    'allowed_headers' => ['Accept', 'Authorization', 'Content-Type', 'X-Requested-With'],

    'exposed_headers' => [],

    'max_age' => 3600,

    // Token Bearer não precisa de credentials; deixe env ligar apenas se algum
    // fluxo passar a depender de cookie. Nunca combine credentials=true com "*".
    'supports_credentials' => filter_var(env('CORS_SUPPORTS_CREDENTIALS', false), FILTER_VALIDATE_BOOL),

];
