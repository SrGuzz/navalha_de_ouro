<?php

namespace App\Listeners;

use App\Enums\ReminderStatus;
use App\Enums\ReminderType;
use App\Events\AppointmentRescheduled;
use App\Models\Agendamento;
use App\Models\AppointmentReminder;
use App\Models\Tenant;
use App\Support\CurrentTenant;
use App\Support\WhatsApp\ReminderSchedule;

/**
 * Reage a um reagendamento: cancela (sem apagar) os lembretes do horário antigo
 * que ainda poderiam ser enviados e garante um lembrete ativo para o novo
 * horário. Roda de forma SÍNCRONA — o Controller o executa dentro da mesma
 * transação da alteração do agendamento, então nunca há "agendamento novo +
 * lembretes antigos ativos + novos ausentes".
 */
class RebuildAppointmentReminders
{
    public function handle(AppointmentRescheduled $event): void
    {
        $tenant = Tenant::find($event->tenantId);
        if ($tenant === null) {
            return;
        }

        app(CurrentTenant::class)->run($tenant, function () use ($event, $tenant) {
            $agendamento = Agendamento::find($event->agendamentoId); // escopado ao tenant
            if ($agendamento === null) {
                return;
            }

            $lead = (int) config('whatsapp.reminder.lead_hours', 24);
            $tz = app(CurrentTenant::class)->timezone();
            $tipo = ReminderType::Reminder24h;
            $novoScheduledFor = ReminderSchedule::scheduledFor($agendamento, $lead, $tz);

            $this->cancelarAntigos($agendamento->id, $tipo, $novoScheduledFor);
            $this->garantirNovo($agendamento->id, $tipo, $novoScheduledFor);
        });
    }

    /** Cancela os lembretes ainda não enviados de horários DIFERENTES do novo. */
    private function cancelarAntigos(string $agendamentoId, ReminderType $tipo, \Illuminate\Support\Carbon $novoScheduledFor): void
    {
        $cancelaveis = array_map(
            fn (ReminderStatus $s) => $s->value,
            array_filter(ReminderStatus::cases(), fn (ReminderStatus $s) => $s->podeSerCancelado()),
        );

        AppointmentReminder::where('agendamento_id', $agendamentoId)
            ->where('type', $tipo->value)
            ->whereIn('status', $cancelaveis)
            ->where('scheduled_for', '!=', $novoScheduledFor)
            ->get()
            ->each(fn (AppointmentReminder $r) => $r->markCancelled());
    }

    /** Garante um lembrete ATIVO para o novo horário (sem duplicar). */
    private function garantirNovo(string $agendamentoId, ReminderType $tipo, \Illuminate\Support\Carbon $novoScheduledFor): void
    {
        $reminder = AppointmentReminder::firstOrCreate(
            ['agendamento_id' => $agendamentoId, 'type' => $tipo->value, 'scheduled_for' => $novoScheduledFor],
            ['status' => ReminderStatus::Scheduled->value, 'attempts' => 0],
        );

        // Se já existia para este exato horário mas estava cancelado/falho, reativa.
        // Nunca reativa um `sent` (histórico preservado).
        if (in_array($reminder->status, [ReminderStatus::Cancelled, ReminderStatus::Failed], true)) {
            $reminder->update([
                'status' => ReminderStatus::Scheduled,
                'cancelled_at' => null,
                'failed_at' => null,
                'last_error' => null,
                'attempts' => 0,
            ]);
        }
    }
}
