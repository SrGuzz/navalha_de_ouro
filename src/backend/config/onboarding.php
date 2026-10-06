<?php

return [
    /*
    | Subdomínios RESERVADOS que nenhuma barbearia pode registrar (infra/rotas da
    | plataforma). Centralizado e configurável — nunca espalhar pelo código.
    */
    'reserved_subdomains' => [
        'www', 'admin', 'api', 'app', 'auth', 'login', 'register', 'cadastro',
        'billing', 'support', 'suporte', 'status', 'mail', 'email', 'static',
        'assets', 'cdn', 'webhooks', 'webhook', 'platform', 'plataforma', 'system',
        'sistema', 'painel', 'dashboard', 'blog', 'docs', 'help', 'ajuda', 'about',
        'contato', 'contact', 'pay', 'pagamento', 'pagamentos', 'checkout',
    ],

    /*
    | Tenant de SISTEMA usado apenas como contexto do OTP de onboarding (o cadastro
    | acontece antes de existir tenant). Reutiliza a infra de OTP/WhatsApp sem
    | duplicar. Não aparece nas listagens da plataforma (is_system = true).
    */
    'system_tenant_id' => env('ONBOARDING_SYSTEM_TENANT_ID', '__platform__'),

    /*
    | Trial de fallback quando um plano pago não define trial_days: garante que o
    | dono entre no sistema (a cobrança real segue o SaaS Billing).
    */
    'fallback_trial_days' => (int) env('ONBOARDING_FALLBACK_TRIAL_DAYS', 7),

    /*
    | Versões vigentes de Termos e Privacidade que o cadastro deve aceitar.
    */
    'terms_version' => env('TERMS_VERSION', '2026-08'),
    'privacy_version' => env('PRIVACY_VERSION', '2026-08'),

    /*
    | Validade (segundos) do código de handoff que transfere a sessão do domínio
    | de cadastro para o subdomínio do tenant.
    */
    'handoff_ttl_seconds' => (int) env('ONBOARDING_HANDOFF_TTL', 300),

    /*
    | Valida se o domínio do e-mail do dono tem registro DNS para receber
    | mensagens (regra `email:dns`). Desligado só nos testes, que não têm rede.
    */
    'email_dns_check' => (bool) env('ONBOARDING_EMAIL_DNS_CHECK', true),
];
