<?php

/*
| Notificações push do app (Web Push / PWA). As chaves VAPID identificam o
| servidor para os serviços de entrega (Google, Apple, Mozilla) e são as
| mesmas para todas as barbearias. Gere com `php artisan push:chaves`.
| Sem as duas chaves, o envio fica desligado (nada quebra).
*/

return [
    'vapid' => [
        'public_key' => env('WEBPUSH_VAPID_PUBLIC_KEY'),
        'private_key' => env('WEBPUSH_VAPID_PRIVATE_KEY'),
        // Contato do responsável pelo envio, exigido pelo padrão (mailto: ou https:).
        'subject' => env('WEBPUSH_VAPID_SUBJECT', 'mailto:contato@navalhacode.com.br'),
    ],

    // Quanto tempo o serviço de entrega guarda a notificação com o aparelho desligado.
    'ttl_seconds' => (int) env('WEBPUSH_TTL_SECONDS', 6 * 3600),

    'timeout_seconds' => (int) env('WEBPUSH_TIMEOUT_SECONDS', 10),
];
