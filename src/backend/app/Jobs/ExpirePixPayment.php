<?php

namespace App\Jobs;

use App\Enums\PaymentMethod;
use App\Enums\PaymentStatus;
use App\Models\Payment;
use App\Models\Tenant;
use App\Support\CurrentTenant;
use App\Support\Payments\AsaasStatusMapper;
use App\Support\Payments\PaymentManager;
use App\Support\Payments\PaymentStatusSynchronizer;
use Illuminate\Bus\Queueable;
use Illuminate\Contracts\Queue\ShouldQueue;
use Illuminate\Foundation\Bus\Dispatchable;
use Illuminate\Queue\InteractsWithQueue;
use Illuminate\Queue\SerializesModels;

/**
 * O prazo do PIX (o contador da tela) acabou sem pagamento: cancela a cobrança
 * no provider — o QR deixa de valer — e libera o horário pela mesma regra do
 * webhook (PaymentStatusSynchronizer). Pago no último instante? Primeiro
 * consulta; se o provider recusar o cancelamento, consulta de novo e confirma
 * o pagamento em vez de cancelar.
 *
 * Agendado na criação da cobrança para o fim do prazo; a reconciliação
 * periódica (payments:reconcile-pix) despacha de novo o que escapar.
 */
class ExpirePixPayment implements ShouldQueue
{
    use Dispatchable, InteractsWithQueue, Queueable, SerializesModels;

    public int $tries = 3;

    public array $backoff = [30, 120];

    public function __construct(
        public string $tenantId,
        public string $paymentId,
    ) {}

    public function handle(PaymentStatusSynchronizer $synchronizer): void
    {
        $tenant = Tenant::find($this->tenantId);
        if ($tenant === null) {
            return;
        }

        app(CurrentTenant::class)->run($tenant, function () use ($tenant, $synchronizer) {
            $payment = Payment::find($this->paymentId); // escopado ao tenant
            if ($payment === null || $payment->status !== PaymentStatus::Pending
                || $payment->method !== PaymentMethod::Pix || ! $payment->provider_payment_id) {
                return;
            }
            // Ainda no prazo (fila síncrona, relógio adiantado): a reconciliação volta depois.
            if ($payment->expires_at === null || $payment->expires_at->isFuture()) {
                return;
            }

            $manager = PaymentManager::for($tenant);
            if ($this->aplicouStatusDoProvider($manager, $payment, $synchronizer)) {
                return; // já pago (webhook atrasado) ou já encerrado no provider
            }

            if ($manager->cancelarNoProvider($payment)->success) {
                $synchronizer->sync($payment->id, PaymentStatus::Expired);

                return;
            }

            // O provider recusou cancelar: pode ter sido pago agora.
            if (! $this->aplicouStatusDoProvider($manager, $payment, $synchronizer)) {
                throw new \RuntimeException('Expiração do PIX: o provider não cancelou a cobrança; nova tentativa.');
            }
        });
    }

    /** Status do provider diferente de pendente (pago, vencido, excluído) vale primeiro. */
    private function aplicouStatusDoProvider(PaymentManager $manager, Payment $payment, PaymentStatusSynchronizer $synchronizer): bool
    {
        $consulta = $manager->providerStatus($payment);
        $status = $consulta->success ? AsaasStatusMapper::fromStatus($consulta->providerStatus) : null;
        if ($status === null || $status === PaymentStatus::Pending) {
            return false;
        }
        $synchronizer->sync($payment->id, $status);

        return true;
    }
}
