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
        // false (padrão): a plataforma desliga os avisos do Asaas por WhatsApp,
        // SMS e ligação para o dono (o e-mail da fatura continua).
        'message_notifications' => (bool) env('SAAS_BILLING_ASAAS_MESSAGE_NOTIFICATIONS', false),
    ],

    /*
    | Dias de tolerância após o vencimento (past_due) antes de suspender.
    */
    'grace_days' => (int) env('SAAS_BILLING_GRACE_DAYS', 7),

    /*
    | Barbearia cuja assinatura terminou (cancelada e com o período encerrado)
    | perde o acesso, como qualquer cancelada. true devolve o comportamento
    | antigo (sem assinatura vigente = acesso livre) enquanto a AW Code decide
    | cada caso; liste-as com `php artisan saas:assinaturas-encerradas`.
    */
    'acesso_apos_encerrar' => (bool) env('SAAS_BILLING_ACESSO_APOS_ENCERRAR', false),

    /*
    | Tempo máximo de cada chamada ao Asaas da plataforma. Os jobs do billing usam
    | timeout maior que a soma das chamadas que fazem, os locks duram mais que o
    | job e o retry_after da fila (90s) fica acima do timeout do job (60s).
    */
    'http' => [
        'timeout' => (int) env('SAAS_BILLING_HTTP_TIMEOUT', 20),
        'connect_timeout' => (int) env('SAAS_BILLING_HTTP_CONNECT_TIMEOUT', 5),
    ],

    /*
    | Reconciliação ativa de faturas SaaS pendentes: janela (horas).
    */
    'reconciliation' => [
        'window_hours' => (int) env('SAAS_BILLING_RECONCILIATION_WINDOW_HOURS', 72),
    ],
];
