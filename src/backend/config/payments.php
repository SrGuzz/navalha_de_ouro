<?php

return [
    /*
    | Provider padrão de pagamentos (fluxo cliente → barbearia). NÃO confundir
    | com o billing do SaaS (barbearia → plataforma), que vive em saas_*.
    */
    'default_provider' => env('PAYMENT_PROVIDER', 'asaas'),

    /*
    | Asaas. As credenciais do tenant ficam (cifradas) em payment_accounts; a
    | chave abaixo é um fallback de plataforma para o modelo de subconta/split
    | futuro. NUNCA logar api_key/webhook_token.
    */
    'asaas' => [
        'environment' => env('ASAAS_ENVIRONMENT', 'sandbox'), // sandbox | production
        'base_url' => env('ASAAS_BASE_URL'),                  // opcional: sobrescreve o padrão por ambiente
        'api_key' => env('ASAAS_API_KEY'),                    // fallback de plataforma (subconta/split)
        'webhook_token' => env('ASAAS_WEBHOOK_TOKEN'),        // valida o header asaas-access-token
    ],

    /*
    | Validade padrão (minutos) de uma cobrança PIX quando o tenant não define.
    */
    'default_expiration_minutes' => (int) env('PAYMENT_DEFAULT_EXPIRATION_MINUTES', 30),

    /*
    | Reconciliação ativa de PIX pendentes: janela (horas) a partir da criação da
    | cobrança em que ainda vale consultar o provider. Fora dela, ignora.
    */
    'reconciliation' => [
        'window_hours' => (int) env('PAYMENT_RECONCILIATION_WINDOW_HOURS', 24),
    ],
];
