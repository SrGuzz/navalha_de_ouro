<?php

namespace App\Models;

use App\Enums\ReminderStatus;
use App\Enums\ReminderType;
use App\Models\Concerns\BelongsToTenant;
use App\Models\Concerns\HasStringId;
use Illuminate\Database\Eloquent\Model;

/**
 * Lembrete lógico de um agendamento e seu ciclo de vida. Fonte da verdade para
 * idempotência (o whatsapp_messages continua sendo só o histórico de mensagens).
 */
class AppointmentReminder extends Model
{
    use BelongsToTenant;
    use HasStringId;

    protected $table = 'appointment_reminders';

    protected $fillable = [
        'id', 'tenant_id', 'agendamento_id', 'type', 'scheduled_for', 'status',
        'attempts', 'dispatched_at', 'sent_at', 'failed_at', 'cancelled_at', 'last_error',
    ];

    protected $casts = [
        'type' => ReminderType::class,
        'status' => ReminderStatus::class,
        'scheduled_for' => 'datetime',
        'dispatched_at' => 'datetime',
        'sent_at' => 'datetime',
        'failed_at' => 'datetime',
        'cancelled_at' => 'datetime',
        'attempts' => 'integer',
    ];

    /**
     * Reivindica o lembrete para disparo de forma ATÔMICA: o UPDATE condicional
     * (status = scheduled) só afeta 1 linha para o primeiro processo; um segundo
     * scheduler concorrente recebe 0 linhas e não redispara. Respeita o escopo
     * de tenant (só reivindica lembretes do próprio tenant).
     */
    public function claim(): bool
    {
        $afetadas = static::query()
            ->whereKey($this->getKey())
            ->where('status', ReminderStatus::Scheduled->value)
            ->update([
                'status' => ReminderStatus::Dispatched->value,
                'dispatched_at' => now(),
                'updated_at' => now(),
            ]);

        if ($afetadas === 1) {
            $this->forceFill(['status' => ReminderStatus::Dispatched, 'dispatched_at' => now()]);

            return true;
        }

        return false;
    }

    public function markSent(): void
    {
        $this->update(['status' => ReminderStatus::Sent, 'sent_at' => now(), 'last_error' => null]);
    }

    public function markRetryable(?string $erro): void
    {
        $this->update(['status' => ReminderStatus::Retryable, 'last_error' => $erro]);
    }

    public function markFailed(?string $erro): void
    {
        $this->update(['status' => ReminderStatus::Failed, 'failed_at' => now(), 'last_error' => $erro]);
    }

    public function markCancelled(): void
    {
        $this->update(['status' => ReminderStatus::Cancelled, 'cancelled_at' => now()]);
    }
}
