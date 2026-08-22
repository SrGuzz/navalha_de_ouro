<?php

namespace App\Jobs;

use App\Enums\SaasInvoiceStatus;
use App\Models\SaasInvoice;
use App\Support\SaasBilling\AsaasSaasStatusMapper;
use App\Support\SaasBilling\SaasBillingManager;
use App\Support\SaasBilling\SaasSubscriptionSynchronizer;
use Illuminate\Bus\Queueable;
use Illuminate\Contracts\Queue\ShouldQueue;
use Illuminate\Foundation\Bus\Dispatchable;
use Illuminate\Queue\InteractsWithQueue;
use Illuminate\Queue\SerializesModels;
use Throwable;

/**
 * Consulta UMA fatura SaaS pendente no provider e aplica a transição pela MESMA
 * regra do webhook (SaasSubscriptionSynchronizer). Falha de comunicação NÃO vira
 * fatura falha: lança para a fila retentar (backoff limitado); a fatura segue
 * pendente.
 */
class ReconcileSaasInvoice implements ShouldQueue
{
    use Dispatchable, InteractsWithQueue, Queueable, SerializesModels;

    public int $tries = 3;

    public array $backoff = [120, 600];

    public function __construct(public string $invoiceId) {}

    public function handle(SaasBillingManager $manager, SaasSubscriptionSynchronizer $synchronizer): void
    {
        $invoice = SaasInvoice::find($this->invoiceId);
        if ($invoice === null || $invoice->status !== SaasInvoiceStatus::Pending || ! $invoice->provider_payment_id) {
            return;
        }

        $resultado = $manager->providerInvoiceStatus($invoice);

        if (! $resultado->success) {
            // Falha de consulta ≠ fatura falha — deixa a fila retentar.
            throw new \RuntimeException('Reconciliação SaaS: falha ao consultar o provider ('.($resultado->errorCode ?? 'erro').').');
        }

        $novo = AsaasSaasStatusMapper::fromStatus($resultado->status);
        if ($novo !== null) {
            $synchronizer->syncInvoice($invoice->id, $novo);
        }
    }

    public function failed(Throwable $e): void
    {
        // Indisponibilidade do provider não altera a fatura.
    }
}
