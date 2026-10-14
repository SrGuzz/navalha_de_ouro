<?php

namespace App\Jobs;

use App\Enums\ReminderStatus;
use App\Enums\WhatsAppMessageStatus;
use App\Models\Agendamento;
use App\Models\AppointmentReminder;
use App\Models\Tenant;
use App\Support\CurrentTenant;
use App\Support\Push\AvisosDeAgendamento;
use App\Support\WhatsApp\ReminderSchedule;
use App\Support\WhatsApp\WhatsAppErrorClassifier;
use App\Support\WhatsApp\WhatsAppManager;
use App\Support\WhatsApp\WhatsAppNotConfiguredException;
use Illuminate\Bus\Queueable;
use Illuminate\Contracts\Queue\ShouldQueue;
use Illuminate\Foundation\Bus\Dispatchable;
use Illuminate\Queue\InteractsWithQueue;
use Illuminate\Queue\SerializesModels;
use Throwable;

/**
 * Processa UM lembrete (já reivindicado pelo Scheduler). Carrega o tenant
 * explicitamente. Só marca `sent` quando o provider aceita. Falha transitória →
 * `retryable` + throw (a fila retenta com backoff); falha definitiva → `failed`
 * sem retry. Nunca reenvia um lembrete já `sent`.
 */
class ProcessAppointmentReminder implements ShouldQueue
{
    use Dispatchable, InteractsWithQueue, Queueable, SerializesModels;

    /** Limite de tentativas da fila — sem retry infinito. */
    public int $tries = 3;

    /** Backoff crescente entre retentativas (segundos). */
    public array $backoff = [60, 300];

    public function __construct(
        public string $tenantId,
        public string $reminderId,
    ) {}

    public function handle(): void
    {
        $tenant = Tenant::find($this->tenantId);
        if ($tenant === null) {
            return;
        }

        app(CurrentTenant::class)->run($tenant, function () use ($tenant) {
            $reminder = AppointmentReminder::find($this->reminderId); // escopado ao tenant

            // Idempotência: ausente, já enviado ou cancelado (ex.: reagendado) → nada a fazer.
            if ($reminder === null
                || $reminder->status === ReminderStatus::Sent
                || $reminder->status === ReminderStatus::Cancelled) {
                return;
            }

            $agendamento = Agendamento::find($reminder->agendamento_id);
            if ($agendamento === null) {
                $reminder->markFailed('agendamento_ausente');

                return;
            }

            // Horário cancelado, concluído ou que virou falta: o lembrete não vale mais.
            if (! in_array($agendamento->status, ['agendado', 'confirmado'], true)) {
                $reminder->markCancelled();

                return;
            }

            // Revalida IMEDIATAMENTE antes do envio: o horário do lembrete ainda
            // corresponde ao agendamento atual? Se o Job foi despachado e o
            // agendamento mudou depois, este lembrete é obsoleto — não envia.
            $lead = ReminderSchedule::antecedenciaMin($tenant);
            $tz = app(CurrentTenant::class)->timezone();
            $esperado = ReminderSchedule::scheduledFor($agendamento, $lead, $tz);
            if (! $reminder->scheduled_for->equalTo($esperado)) {
                $reminder->markCancelled();

                return;
            }

            // Notificação do app junto com o WhatsApp, só na primeira tentativa
            // (as retentativas são do WhatsApp e não podem repetir a notificação).
            if ((int) $reminder->attempts === 0) {
                AvisosDeAgendamento::lembrete($agendamento);
            }

            $reminder->update([
                'status' => ReminderStatus::Processing,
                'attempts' => $reminder->attempts + 1,
            ]);

            try {
                $mensagem = WhatsAppManager::for($tenant)
                    ->sendAppointmentTemplate($reminder->type->template(), $agendamento);
            } catch (WhatsAppNotConfiguredException) {
                $reminder->markFailed('not_configured'); // definitivo

                return;
            }

            if ($mensagem && $mensagem->status === WhatsAppMessageStatus::Sent) {
                $reminder->markSent();

                return;
            }

            $erro = $mensagem?->error_code ?? 'sem_telefone';

            if (WhatsAppErrorClassifier::isRetryable($erro)) {
                $reminder->markRetryable($erro);
                // Propaga p/ a fila retentar (respeitando $tries/$backoff).
                throw new \RuntimeException("Falha transitória no lembrete: {$erro}");
            }

            $reminder->markFailed($erro); // definitivo → sem retry automático
        });
    }

    /** Chamado quando as retentativas se esgotam: estado terminal. */
    public function failed(Throwable $e): void
    {
        $tenant = Tenant::find($this->tenantId);
        if ($tenant === null) {
            return;
        }

        app(CurrentTenant::class)->run($tenant, function () {
            $reminder = AppointmentReminder::find($this->reminderId);
            if ($reminder && $reminder->status !== ReminderStatus::Sent) {
                $reminder->markFailed('retry_esgotado');
            }
        });
    }
}
