<?php

namespace App\Console\Commands;

use App\Enums\ReminderStatus;
use App\Enums\ReminderType;
use App\Jobs\ProcessAppointmentReminder;
use App\Models\Agendamento;
use App\Models\AppointmentReminder;
use App\Models\Tenant;
use App\Support\CurrentTenant;
use App\Support\WhatsApp\ReminderSchedule;
use Illuminate\Console\Command;
use Illuminate\Database\QueryException;
use Illuminate\Support\Carbon;

/**
 * Scheduler de lembretes. NÃO envia: (1) materializa um appointment_reminder por
 * agendamento que entra na janela (respeitando o fuso de CADA tenant), com
 * idempotência via UNIQUE; (2) reivindica atomicamente os vencidos e despacha um
 * Job por lembrete. O envio real e o ciclo de vida ficam no Job/WhatsAppManager.
 *
 * Dois schedulers concorrentes não duplicam: o UNIQUE impede linhas repetidas e
 * o claim() (UPDATE condicional) garante que só um processo despacha cada linha.
 */
class SendDueAppointmentReminders extends Command
{
    protected $signature = 'whatsapp:send-reminders';

    protected $description = 'Materializa e despacha lembretes de WhatsApp (por tenant, respeitando o fuso).';

    public function handle(CurrentTenant $currentTenant): int
    {
        $tipo = ReminderType::Reminder24h;
        $total = 0;

        // Tenant é a raiz (não tenant-scoped); percorre os que podem operar.
        $tenants = Tenant::all()->filter(fn (Tenant $t) => $t->status->podeOperar());

        foreach ($tenants as $tenant) {
            $total += $currentTenant->run($tenant, function () use ($tenant, $currentTenant, $tipo) {
                // Antecedência escolhida pela barbearia (minutos).
                $lead = ReminderSchedule::antecedenciaMin($tenant);
                $tz = $currentTenant->timezone();
                $agora = Carbon::now($tz);
                $limite = $agora->copy()->addMinutes($lead);

                $this->materializar($tipo, $lead, $tz, $agora, $limite);

                return $this->despacharVencidos($tenant);
            });
        }

        $this->info("Lembretes despachados: {$total}");

        return self::SUCCESS;
    }

    /** Cria (idempotente) um lembrete para cada agendamento dentro da janela. */
    private function materializar(ReminderType $tipo, int $lead, string $tz, Carbon $agora, Carbon $limite): void
    {
        $candidatos = Agendamento::query()
            ->whereNotNull('cliente_id')
            ->whereIn('status', ['agendado', 'confirmado'])
            ->whereDate('data', '>=', $agora->toDateString())
            ->whereDate('data', '<=', $limite->toDateString())
            ->get();

        foreach ($candidatos as $ag) {
            $inicio = ReminderSchedule::start($ag, $tz);

            // Só dentro da janela (futuro e a até `lead` horas).
            if ($inicio->lte($agora) || $inicio->gt($limite)) {
                continue;
            }

            $scheduledFor = ReminderSchedule::scheduledFor($ag, $lead, $tz);

            try {
                AppointmentReminder::firstOrCreate(
                    ['agendamento_id' => $ag->id, 'type' => $tipo->value, 'scheduled_for' => $scheduledFor],
                    ['status' => ReminderStatus::Scheduled->value, 'attempts' => 0],
                );
            } catch (QueryException) {
                // Criado concorrentemente por outro scheduler — o UNIQUE garante unicidade.
            }
        }
    }

    /** Reivindica atomicamente e despacha os lembretes vencidos. */
    private function despacharVencidos(Tenant $tenant): int
    {
        $despachados = 0;

        $vencidos = AppointmentReminder::where('status', ReminderStatus::Scheduled->value)
            ->where('scheduled_for', '<=', now())
            ->get();

        foreach ($vencidos as $reminder) {
            if ($reminder->claim()) {
                ProcessAppointmentReminder::dispatch($tenant->id, $reminder->id);
                $despachados++;
            }
        }

        return $despachados;
    }
}
