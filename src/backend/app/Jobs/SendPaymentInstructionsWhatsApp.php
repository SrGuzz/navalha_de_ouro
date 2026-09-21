<?php

namespace App\Jobs;

use App\Models\Agendamento;
use App\Models\Payment;
use App\Models\Tenant;
use App\Support\CurrentTenant;
use App\Support\WhatsApp\WhatsAppManager;
use Illuminate\Bus\Queueable;
use Illuminate\Contracts\Queue\ShouldQueue;
use Illuminate\Foundation\Bus\Dispatchable;
use Illuminate\Queue\InteractsWithQueue;
use Illuminate\Queue\SerializesModels;

/**
 * Envia as instruções de pagamento por WhatsApp. Carrega o tenant explicitamente
 * (worker sem Request) e roda sob o contexto para o isolamento valer.
 */
class SendPaymentInstructionsWhatsApp implements ShouldQueue
{
    use Dispatchable, InteractsWithQueue, Queueable, SerializesModels;

    public function __construct(
        public string $tenantId,
        public string $paymentId,
    ) {}

    public function handle(): void
    {
        $tenant = Tenant::find($this->tenantId);
        if ($tenant === null) {
            return;
        }

        app(CurrentTenant::class)->run($tenant, function () use ($tenant) {
            $payment = Payment::find($this->paymentId);
            if ($payment === null || ! $payment->agendamento_id) {
                return;
            }

            $agendamento = Agendamento::find($payment->agendamento_id);
            if ($agendamento === null) {
                return;
            }

            // O copia-e-cola do PIX (pix_payload) vai na mensagem para o cliente
            // pagar direto pelo app do banco, sem precisar abrir o sistema.
            WhatsAppManager::for($tenant)->sendPaymentInstructions(
                $agendamento,
                $payment->id,
                (string) $payment->amount,
                $payment->pix_payload,
            );
        });
    }
}
