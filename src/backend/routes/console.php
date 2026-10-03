<?php

use Illuminate\Foundation\Inspiring;
use Illuminate\Support\Facades\Artisan;
use Illuminate\Support\Facades\Cache;
use Illuminate\Support\Facades\Schedule;

Artisan::command('inspire', function () {
    $this->comment(Inspiring::quote());
})->purpose('Display an inspiring quote');

// Heartbeat do scheduler: grava um timestamp na cadência configurada.
// `ops:status` usa TTL/tolerância compatíveis para detectar cron parado.
Schedule::call(fn () => Cache::put(
    'scheduler:heartbeat',
    now()->toIso8601String(),
    now()->addMinutes(config('operations.scheduler_heartbeat_ttl_minutes')),
))
    ->cron(config('operations.scheduler_heartbeat_cron'))
    ->name('scheduler-heartbeat')
    ->withoutOverlapping();

// Lembretes de WhatsApp: verifica de tempos em tempos quais agendamentos
// entraram na janela de lembrete e despacha os Jobs. withoutOverlapping evita
// duas execuções simultâneas; a idempotência real é a marca lembrete_enviado_em.
Schedule::command('whatsapp:send-reminders')
    ->cron(config('operations.whatsapp_reminders_cron'))
    ->withoutOverlapping();

// Reconciliação ativa de PIX pendentes: não depende só do webhook. Só despacha
// Jobs (a consulta ao provider é feita na fila); withoutOverlapping evita pilha.
Schedule::command('payments:reconcile-pix')
    ->cron(config('operations.payment_reconcile_cron'))
    ->withoutOverlapping();

// Billing SaaS: ciclo de vida por tempo (trial/grace) — diário.
Schedule::command('saas:process-subscription-lifecycle')
    ->cron(config('operations.saas_lifecycle_cron'))
    ->withoutOverlapping();

// Painel da plataforma: foto dos indicadores de estado (MRR, status). A linha
// do dia é atualizada a cada execução — o histórico dos gráficos vem daqui.
// Frequências configuráveis por env: em homolog (Neon gratuito) alinhar as
// tarefas no mesmo minuto deixa o banco dormir entre as execuções.
Schedule::command('platform:metrics-snapshot')
    ->cron(config('operations.platform_metrics_cron'))
    ->withoutOverlapping();

// Billing SaaS: reconciliação ativa das faturas pendentes.
Schedule::command('saas:reconcile-invoices')
    ->cron(config('operations.saas_invoices_cron'))
    ->withoutOverlapping();
