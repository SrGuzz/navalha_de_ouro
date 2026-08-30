<?php

namespace App\Jobs;

use App\Models\SaasSubscription;
use App\Support\SaasBilling\SaasBillingManager;
use App\Support\SaasBilling\SaasInvoiceRegistrar;
use App\Support\SaasBilling\SaasSubscriptionSynchronizer;
use Illuminate\Bus\Queueable;
use Illuminate\Contracts\Queue\ShouldQueue;
use Illuminate\Foundation\Bus\Dispatchable;
use Illuminate\Queue\InteractsWithQueue;
use Illuminate\Queue\SerializesModels;
use Throwable;

/**
 * Reconciliação de UMA assinatura recorrente: puxa as cobranças da assinatura no
 * provider e registra localmente as que faltam (webhook de CRIAÇÃO perdido),
 * pela MESMA regra do webhook (registrar + synchronizer). Complementa
 * ReconcileSaasInvoice (que só recupera o STATUS de faturas já existentes).
 * Falha de comunicação NÃO altera nada: lança para a fila retentar.
 */
class ReconcileSaasSubscriptionInvoices implements ShouldQueue
{
    use Dispatchable, InteractsWithQueue, Queueable, SerializesModels;

    public int $tries = 3;

    public array $backoff = [120, 600];

    public function __construct(public string $subscriptionId) {}

    public function handle(
        SaasBillingManager $manager,
        SaasInvoiceRegistrar $registrar,
        SaasSubscriptionSynchronizer $synchronizer,
    ): void {
        $sub = SaasSubscription::find($this->subscriptionId);
        if ($sub === null || ! $sub->provider_subscription_id) {
            return;
        }

        $manager->reconcileSubscriptionInvoices($sub, $registrar, $synchronizer);
    }

    public function failed(Throwable $e): void
    {
        // Indisponibilidade do provider não altera assinaturas nem faturas.
    }
}
