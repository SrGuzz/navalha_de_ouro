<?php

return [
    /*
    | Domínio-base do SaaS. O subdomínio à esquerda identifica o tenant:
    |   navalhadeouro.meudominio.com.br → subdomínio "navalhadeouro".
    */
    'domain' => env('TENANT_DOMAIN', 'meudominio.com.br'),

    /*
    | Host exclusivo do painel administrativo da plataforma. As rotas globais
    | /api/platform não são servidas pelos subdomínios das barbearias em produção.
    */
    'platform_host' => env(
        'PLATFORM_HOST',
        'app.'.env('TENANT_DOMAIN', 'meudominio.com.br'),
    ),

    /*
    | Subdomínio usado quando o Host não tem um (localhost / 127.0.0.1 no dev).
    | É uma configuração EXPLÍCITA de ambiente — não um fallback silencioso para
    | outro tenant. Em produção, deixe vazio para exigir subdomínio real.
    */
    'local_subdomain' => env('TENANT_LOCAL_SUBDOMAIN', 'navalhadeouro'),

    /*
    | Id/nome do tenant semente (apenas para seeders/tinker criarem o tenant
    | inicial). NÃO é usado como default nas operações da aplicação.
    */
    'default_id' => env('TENANT_DEFAULT_ID', 'unidade-pinheiros'),
    'name' => env('TENANT_DEFAULT_NAME', 'Barbearia Navalha de Ouro'),

    /*
    | Fuso padrão para novos tenants. O fuso efetivo é o do tenant atual
    | (coluna tenants.timezone) via CurrentTenant::timezone().
    */
    'timezone' => env('TENANT_TIMEZONE', 'America/Sao_Paulo'),
];
