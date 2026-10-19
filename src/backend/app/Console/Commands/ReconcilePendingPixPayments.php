<?php

namespace App\Console\Commands;

use App\Enums\PaymentMethod;
use App\Enums\PaymentStatus;
use App\Jobs\ExpirePixPayment;
use App\Jobs\ReconcilePaymentRefund;
use App\Jobs\ReconcilePixPayment;
use App\Models\Payment;
use App\Models\Scopes\TenantScope;
use Illuminate\Console\Command;

/**
 * Reconciliação ativa: NÃO depende só do webhook. Encontra PIX que continuam
 * `pending` (elegíveis e dentro da janela) e despacha um Job por pagamento. O
 * Scheduler NÃO chama o provider — quem consulta o Asaas é o Job, na fila.
 */
class ReconcilePendingPixPayments extends Command
{
    protected $signature = 'payments:reconcile-pix';

    protected $description = 'Despacha a reconciliação de cobranças PIX pendentes (consulta feita no Job).';

    public function handle(): int
    {
        $janelaHoras = (int) config('payments.reconciliation.window_hours', 24);
        $limite = now()->subHours($janelaHoras);

        // Nível de plataforma (sem contexto de tenant): só LÊ e despacha. Nunca
        // reconcilia pagamentos já paid/cancelled/refunded/expired/failed.
        $pendentes = Payment::withoutGlobalScope(TenantScope::class)
            ->where('method', PaymentMethod::Pix->value)
            ->where('status', PaymentStatus::Pending->value)
            ->whereNotNull('provider_payment_id')
            ->where('created_at', '>=', $limite)
            ->get();

        foreach ($pendentes as $payment) {
            // Prazo vencido: o mesmo job do fim do prazo (cancela e libera o
            // horário) — cobre o que a fila deixou passar.
            $payment->expires_at?->isPast()
                ? ExpirePixPayment::dispatch($payment->tenant_id, $payment->id)
                : ReconcilePixPayment::dispatch($payment->tenant_id, $payment->id);
        }

        // Refund recovery has no 24h window and includes card payments. It never resubmits POST.
        Payment::withoutGlobalScope(TenantScope::class)
            ->whereNotNull('provider_payment_id')
            ->where(function ($q) {
                $q->whereHas('refundOperation', fn ($q) => $q->whereIn('status', ['requested', 'pending'])
                    ->orWhere(fn ($q) => $q->whereNotNull('intent')->whereNotNull('accepted_at')->whereNull('finalized_at')))
                    ->orWhere(fn ($q) => $q->where('status', PaymentStatus::Refunded)->whereDoesntHave('refundOperation'));
            })->each(fn ($payment) => ReconcilePaymentRefund::dispatch($payment->tenant_id, $payment->id));

        $this->info("Reconciliações despachadas: {$pendentes->count()}");

        return self::SUCCESS;
    }
}
