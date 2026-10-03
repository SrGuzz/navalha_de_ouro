<?php

return [
    'scheduler_heartbeat_cron' => env('SCHEDULER_HEARTBEAT_CRON', '* * * * *'),
    'whatsapp_reminders_cron' => env('WHATSAPP_REMINDERS_CRON', '*/15 * * * *'),
    'payment_reconcile_cron' => env('PAYMENT_RECONCILE_CRON', '*/5 * * * *'),
    'saas_lifecycle_cron' => env('SAAS_LIFECYCLE_CRON', '0 3 * * *'),
    'saas_invoices_cron' => env('SAAS_INVOICES_CRON', '0 * * * *'),
    'platform_metrics_cron' => env('PLATFORM_METRICS_CRON', '0 * * * *'),
];
