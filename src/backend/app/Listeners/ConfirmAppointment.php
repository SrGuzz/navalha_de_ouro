<?php

namespace App\Listeners;

use App\Events\AppointmentConfirmed;
use App\Events\PaymentPaid;
use App\Models\Agendamento;
use App\Models\Payment;
use App\Models\Tenant;
use App\Support\CurrentTenant;
use App\Support\Payments\PaymentRefundService;
use Illuminate\Support\Facades\DB;

/**
 * Pagamento confirmado → confirma o agendamento QUANDO o tenant configurou
 * auto-confirmação, e dispara a confirmação por WhatsApp (reaproveitando a
 * pipeline da Fase D via AppointmentConfirmed). Payment e WhatsApp seguem
 * desacoplados: este listener não fala com a Meta diretamente.
 */
class ConfirmAppointment
{
    public function handle(PaymentPaid $event): void
    {
        $tenant = Tenant::find($event->tenantId);
        if ($tenant === null) {
            return;
        }

        app(CurrentTenant::class)->run($tenant, function () use ($event, $tenant) {
            // Só auto-confirma quando o tenant pede (senão o agendamento fica como está).
            if (! $tenant->auto_confirm_after_payment) {
                return;
            }

            $payment = Payment::find($event->paymentId); // escopado ao tenant
            if ($payment === null || ! $payment->agendamento_id) {
                return;
            }

            DB::transaction(function () use ($payment, $tenant) {
                $agendamento = Agendamento::whereKey($payment->agendamento_id)->lockForUpdate()->first();
                $payment = Payment::whereKey($payment->id)->lockForUpdate()->first();
                if (! $agendamento || ! $payment || app(PaymentRefundService::class)->blocksPaidEffects($payment)
                    || in_array($agendamento->status, ['cancelado', 'concluido', 'noshow'], true)) {
                    return;
                }
                $agendamento->update(['status' => 'confirmado', 'pago' => true]);
                if ($agendamento->cliente_id) {
                    AppointmentConfirmed::dispatch($tenant->id, $agendamento->id);
                }
            });
        });
    }
}
