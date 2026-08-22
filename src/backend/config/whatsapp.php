<?php

return [
    /*
    | Provider padrão para novas contas e para a conta da plataforma.
    */
    'default_provider' => env('WHATSAPP_PROVIDER', 'meta'),

    /*
    | Idioma dos templates aprovados na Meta. Configurável (não hard-coded).
    */
    'language' => env('WHATSAPP_TEMPLATE_LANGUAGE', 'pt_BR'),

    /*
    | Meta Cloud API.
    */
    'meta' => [
        'base_url' => env('META_GRAPH_URL', 'https://graph.facebook.com'),
        'api_version' => env('META_GRAPH_VERSION', 'v21.0'),
    ],

    /*
    | Conta CENTRAL da plataforma (modo whatsapp_mode = platform). Única para
    | todos os tenants — NÃO duplicar por tenant. Vem só do ambiente. Sem valores
    | fictícios: se faltar em produção, o WhatsAppManager falha explicitamente.
    */
    'platform' => [
        'provider' => env('WHATSAPP_PROVIDER', 'meta'),
        'phone_number_id' => env('META_WHATSAPP_PHONE_NUMBER_ID'),
        'waba_id' => env('META_WHATSAPP_WABA_ID'),
        'business_id' => env('META_WHATSAPP_BUSINESS_ID'),
        'access_token' => env('META_WHATSAPP_ACCESS_TOKEN'),
    ],

    /*
    | Token do handshake GET do webhook (hub.verify_token).
    */
    'webhook_verify_token' => env('META_WHATSAPP_VERIFY_TOKEN'),

    /*
    | App Secret da Meta — usado para validar a assinatura X-Hub-Signature-256
    | do webhook POST (HMAC SHA-256 sobre o corpo RAW). NUNCA logar este valor.
    */
    'app_secret' => env('META_APP_SECRET'),

    /*
    | Lembretes automáticos: janela (em horas) antes do início do agendamento
    | em que o lembrete deve ser disparado.
    */
    'reminder' => [
        'lead_hours' => (int) env('WHATSAPP_REMINDER_LEAD_HOURS', 24),
    ],

    /*
    | OTP (verificação de telefone via conta central).
    */
    'otp' => [
        'length' => 6,
        'ttl_minutes' => 10,      // validade do código
        'max_attempts' => 5,      // tentativas de digitar o código
        'max_resends' => 3,       // reenvios por janela
        'resend_cooldown_seconds' => 60,
        'verification_ttl_minutes' => 15, // validade do token pós-verificação (janela p/ concluir o cadastro)
    ],
];
