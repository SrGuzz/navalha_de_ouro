<?php

return [
    /*
    | Cobrança do SaaS (plataforma → tenant). Domínio SEPARADO de config/payments
    | (cliente → barbearia). Aqui a conta Asaas é a DA PLATAFORMA (credenciais
    | globais); nunca se copia API key para registros de tenant.
    */
    'provider' => env('SAAS_BILLING_PROVIDER', 'asaas'),

    'asaas' => [
        'environment' => env('SAAS_BILLING_ASAAS_ENVIRONMENT', env('ASAAS_ENVIRONMENT', 'sandbox')),
        'base_url' => env('SAAS_BILLING_ASAAS_BASE_URL'),
        'api_key' => env('SAAS_BILLING_ASAAS_API_KEY'),          // chave da conta da plataforma
        'webhook_token' => env('SAAS_BILLING_ASAAS_WEBHOOK_TOKEN'), // header asaas-access-token
    ],

    /*
    | Dias de tolerância após o vencimento (past_due) antes de suspender.
    */
    'grace_days' => (int) env('SAAS_BILLING_GRACE_DAYS', 7),

    /*
    | Reconciliação ativa de faturas SaaS pendentes: janela (horas).
    */
    'reconciliation' => [
        'window_hours' => (int) env('SAAS_BILLING_RECONCILIATION_WINDOW_HOURS', 72),
    ],
];
