<?php

namespace App\Jobs;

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
use Throwable;

/**
 * Consulta o status de UM PIX pendente no provider e aplica a transição pela
 * MESMA regra do webhook (PaymentStatusSynchronizer). Carrega o tenant
 * explicitamente.
 *
 * Falha de COMUNICAÇÃO com o provider NÃO vira `failed`: distingue "pagamento
 * falhou" de "não deu para consultar" — nesse caso lança para a fila retentar
 * (com backoff limitado); o pagamento continua pending.
 */
class ReconcilePixPayment implements ShouldQueue
{
    use Dispatchable, InteractsWithQueue, Queueable, SerializesModels;

    public int $tries = 3;

    public array $backoff = [60, 300];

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

            // Só pagamentos ainda pendentes entram; paid/cancelled/refunded saem.
            if ($payment === null || $payment->status !== PaymentStatus::Pending || ! $payment->provider_payment_id) {
                return;
            }

            $resultado = PaymentManager::for($tenant)->providerStatus($payment);

            if (! $resultado->success) {
                // NÃO marca failed: foi falha de consulta, não de pagamento.
                throw new \RuntimeException('Reconciliação: falha ao consultar o provider ('.($resultado->errorCode ?? 'erro').').');
            }

            $novo = AsaasStatusMapper::fromStatus($resultado->providerStatus);
            if ($novo !== null && $novo !== PaymentStatus::Pending) {
                // Mesma regra do webhook: idempotente, com lock e guarda de estado.
                $synchronizer->sync($payment->id, $novo);
            }
        });
    }

    /** Retentativas esgotadas: apenas registra — nunca marca o pagamento como failed. */
    public function failed(Throwable $e): void
    {
        // Sem efeito no Payment: uma indisponibilidade do provider não é falha de pagamento.
    }
}
