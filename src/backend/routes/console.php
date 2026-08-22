<?php

use Illuminate\Foundation\Inspiring;
use Illuminate\Support\Facades\Artisan;
use Illuminate\Support\Facades\Cache;
use Illuminate\Support\Facades\Schedule;

Artisan::command('inspire', function () {
    $this->comment(Inspiring::quote());
})->purpose('Display an inspiring quote');

// Heartbeat do scheduler: grava um timestamp a cada minuto. `ops:status` e a
// monitoração usam isso para detectar scheduler parado (cron quebrado).
Schedule::call(fn () => Cache::put('scheduler:heartbeat', now()->toIso8601String(), now()->addMinutes(30)))
    ->everyMinute()
    ->name('scheduler-heartbeat')
    ->withoutOverlapping();

// Lembretes de WhatsApp: verifica de tempos em tempos quais agendamentos
// entraram na janela de lembrete e despacha os Jobs. withoutOverlapping evita
// duas execuções simultâneas; a idempotência real é a marca lembrete_enviado_em.
Schedule::command('whatsapp:send-reminders')
    ->everyFifteenMinutes()
    ->withoutOverlapping();

// Reconciliação ativa de PIX pendentes: não depende só do webhook. Só despacha
// Jobs (a consulta ao provider é feita na fila); withoutOverlapping evita pilha.
Schedule::command('payments:reconcile-pix')
    ->everyFiveMinutes()
    ->withoutOverlapping();

// Billing SaaS: ciclo de vida por tempo (trial/grace) — diário.
Schedule::command('saas:process-subscription-lifecycle')
    ->dailyAt('03:00')
    ->withoutOverlapping();

// Billing SaaS: reconciliação ativa das faturas pendentes.
Schedule::command('saas:reconcile-invoices')
    ->hourly()
    ->withoutOverlapping();
