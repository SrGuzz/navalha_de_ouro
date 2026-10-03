<?php

return [
    'scheduler_heartbeat_cron' => env('SCHEDULER_HEARTBEAT_CRON', '* * * * *'),
    'scheduler_heartbeat_ttl_minutes' => (int) env('SCHEDULER_HEARTBEAT_TTL_MINUTES', 30),
    'scheduler_heartbeat_max_age_minutes' => (int) env('SCHEDULER_HEARTBEAT_MAX_AGE_MINUTES', 10),
    'whatsapp_reminders_cron' => env('WHATSAPP_REMINDERS_CRON', '*/15 * * * *'),
    'payment_reconcile_cron' => env('PAYMENT_RECONCILE_CRON', '*/5 * * * *'),
    'saas_lifecycle_cron' => env('SAAS_LIFECYCLE_CRON', '0 3 * * *'),
    'saas_invoices_cron' => env('SAAS_INVOICES_CRON', '0 * * * *'),
    'platform_metrics_cron' => env('PLATFORM_METRICS_CRON', '0 * * * *'),
];
